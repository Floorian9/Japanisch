// Sprachausgabe: ElevenLabs (direkt aus dem Browser) + Audio-Cache in IndexedDB, Fallback speechSynthesis (ja-JP).
// Schnittstelle: speak(markup, {rate}) → Promise (endet nach dem Abspielen), stop().
// Key/Stimme/Modell liegen in kv (apiKey, voiceId, ttsModel) – nie in config.js, nie im Backup (Key).
// Gesprochen wird die Lesung (Kana, aus {漢字|かんじ}), damit Kanji nicht falsch gelesen werden.
import { reading, surface } from './ja.js';
import { get, put, getAll, clear, kvGet, kvSet } from './db.js';
import { toast } from './ui.js';
import { CONFIG } from '../config.js';

const API = 'https://api.elevenlabs.io/v1';
const FORMAT = 'mp3_22050_32'; // klein: ~4 KB pro Sekunde
export const MODELS = [
  ['eleven_multilingual_v2', 'Multilingual v2 (Qualität, 1 Credit/Zeichen)'],
  ['eleven_flash_v2_5', 'Flash v2.5 (günstig, 0,5 Credit/Zeichen)'],
  ['eleven_v3', 'v3 (ausdrucksstark, neu)'],
];

// ---------- Konfiguration ----------
let cfg = null;
export async function getTts() {
  cfg ??= {
    apiKey: await kvGet('apiKey', ''),
    voiceId: await kvGet('voiceId', CONFIG.voiceId || ''),
    model: await kvGet('ttsModel', CONFIG.ttsModel || MODELS[0][0]),
  };
  return cfg;
}
export async function setTts(patch) {
  const c = await getTts();
  Object.assign(c, patch);
  if ('apiKey' in patch) await kvSet('apiKey', c.apiKey);
  if ('voiceId' in patch) await kvSet('voiceId', c.voiceId);
  if ('model' in patch) await kvSet('ttsModel', c.model);
}
const ready = (c) => !!(c.apiKey && c.voiceId);

// ---------- Cache ----------
const spoken = (markup) => reading(markup).replace(/\s+/g, ' ').trim();

async function keyOf(c, text) {
  const buf = new TextEncoder().encode(`${c.voiceId}|${c.model}|${text}`);
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function fetchMp3(c, text) {
  const body = { text, model_id: c.model };
  if (/v2_5|v3/.test(c.model)) body.language_code = 'ja'; // multilingual_v2 kennt den Parameter nicht
  const r = await fetch(`${API}/text-to-speech/${encodeURIComponent(c.voiceId)}?output_format=${FORMAT}`, {
    method: 'POST',
    headers: { 'xi-api-key': c.apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    let msg = '';
    try { const j = await r.json(); msg = j.detail?.message || j.detail?.status || ''; } catch {}
    const e = new Error(`ElevenLabs ${r.status}${msg ? ': ' + msg : ''}`);
    e.status = r.status;
    throw e;
  }
  return r.blob();
}

const inflight = new Map();
/** Blob aus Cache oder (mit Key) von der API; null ohne Key. */
async function audioFor(markup) {
  const c = await getTts();
  const text = spoken(markup);
  if (!ready(c) || !text) return null;
  const k = await keyOf(c, text);
  const hit = await get('audio', k);
  if (hit) return hit.blob;
  if (!inflight.has(k)) {
    inflight.set(k, fetchMp3(c, text)
      .then(async (blob) => { await put('audio', { k, blob, chars: text.length, ts: Date.now() }); return blob; })
      .finally(() => inflight.delete(k)));
  }
  return inflight.get(k);
}

// ---------- Wiedergabe ----------
let voice = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices();
  voice = vs.find((v) => v.lang === 'ja-JP') || vs.find((v) => v.lang?.toLowerCase().startsWith('ja')) || null;
}
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', pickVoice);

function speakSynth(markup, rate) {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  if (!voice) pickVoice();
  const u = new SpeechSynthesisUtterance(surface(markup));
  u.lang = 'ja-JP';
  if (voice) u.voice = voice;
  u.rate = rate;
  return new Promise((res) => { u.onend = u.onerror = res; speechSynthesis.speak(u); });
}

let seq = 0;      // jede neue Wiedergabe macht ältere ungültig
let player = null; // {audio, url, done}
function killPlayer() {
  if (!player) return;
  player.audio.pause();
  URL.revokeObjectURL(player.url);
  player.done();
  player = null;
}

let lastErr = 0;
function warn(e) {
  console.warn('TTS:', e);
  if (Date.now() - lastErr < 30000) return;
  lastErr = Date.now();
  const bad = e.status === 401 || e.status === 403 || e.status === 404 || e.status === 422;
  toast(bad ? `Audio: ${e.message} – Fallback-Stimme` : 'Audio: keine Verbindung – Fallback-Stimme');
}

export async function speak(markup, { rate = 1 } = {}) {
  stop();
  const my = seq;
  let blob = null;
  try { blob = await audioFor(markup); } catch (e) { warn(e); }
  if (my !== seq) return; // inzwischen etwas anderes gestartet
  if (!blob) return speakSynth(markup, rate);
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.preservesPitch = true;
  audio.playbackRate = rate;
  return new Promise((res) => {
    player = { audio, url, done: res };
    const end = () => { if (player?.audio === audio) { URL.revokeObjectURL(url); player = null; } res(); };
    audio.onended = end;
    audio.onerror = () => { end(); };
    audio.play().catch(end);
  });
}

export function stop() {
  seq++;
  killPlayer();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

// ---------- Vorladen, Statistik, Test ----------
/** Zählt, was für diese Texte noch fehlt: {n, todo, chars} (chars = Zeichen der noch nicht gecachten). */
export async function estimate(markups) {
  const c = await getTts();
  const texts = [...new Set(markups.map(spoken).filter(Boolean))];
  let todo = 0, chars = 0;
  for (const t of texts) {
    if (!(await get('audio', await keyOf(c, t)))) { todo++; chars += t.length; }
  }
  return { n: texts.length, todo, chars };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Lädt fehlende Texte mit `par` parallelen Anfragen. onProgress(done, total, failed).
 *  429/5xx → kurz warten und bis zu 4× wiederholen. 401/403 (Key, Rechte, Credits) → Abbruch mit Fehler.
 *  Andere Fehler zählen als failed, der Rest läuft weiter. Bereits gecachte Texte kosten nichts → jederzeit fortsetzbar.
 *  Ergebnis: {done, failed, total} */
export async function preload(markups, onProgress, signal, par = 3) {
  const c = await getTts();
  if (!ready(c)) throw new Error('Key oder Stimme fehlt.');
  const texts = [...new Set(markups.map(spoken).filter(Boolean))];
  let i = 0, done = 0, failed = 0, fatal = null;
  async function one(t) {
    for (let tries = 0; ; tries++) {
      try { if (!(await get('audio', await keyOf(c, t)))) await audioFor(t); return true; }
      catch (e) {
        if (e.status === 401 || e.status === 403) { fatal = e; return false; }
        if (!navigator.onLine) { fatal = new Error('Keine Internetverbindung'); return false; }
        const retry = e.status === 429 || e.status >= 500 || !e.status;
        if (!retry || tries >= 4 || signal?.aborted) { console.warn('Vorladen:', t, e); return false; }
        await wait(2000 * 2 ** tries);
      }
    }
  }
  async function worker() {
    while (!fatal && !signal?.aborted && i < texts.length) {
      const t = texts[i++];
      if (!(await one(t))) failed++;
      onProgress?.(++done, texts.length, failed);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, par) }, worker));
  if (fatal) throw fatal;
  return { done, failed, total: texts.length };
}

export async function cacheStats() {
  const all = await getAll('audio');
  return { n: all.length, chars: all.reduce((s, a) => s + (a.chars || 0), 0), bytes: all.reduce((s, a) => s + (a.blob?.size || 0), 0) };
}
export const clearCache = () => clear('audio');

/** Stimmen des Accounts (für die Auswahl in den Einstellungen) */
export async function listVoices(apiKey) {
  const r = await fetch(`${API}/voices`, { headers: { 'xi-api-key': apiKey } });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
  const j = await r.json();
  return (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name, lang: v.labels?.language || '' }));
}
