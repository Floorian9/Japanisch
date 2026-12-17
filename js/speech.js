// Sprechen: Spracherkennung (ja-JP), Aussprache-Vergleich, Aufnahme (MediaRecorder), Mikro-Panel.
// Vergleich ohne Wörterbuch: Zielsatz = Tokenfolge, Kanji-Token gilt als Schrift ODER Lesung, Kana einzeln.
// Levenshtein über diesen Graphen; ein erkanntes Kanji/eine Ziffer darf 1–3 Ziel-Kana „schlucken“ (Kosten 0,5),
// weil die Erkennung oft 分かりました statt わかりました schreibt; Kanji gegen anderes Kanji/Ziffer kostet ebenfalls 0,5.
// Score = 1 − Abstand / Länge der Lesung.
import { parse, normalize, toNodes } from './ja.js';
import { h } from './ui.js';
import { stop as stopTts } from './tts.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = () => !!SR;
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

export const ERR = {
  'no-speech': 'Nichts gehört – bitte nochmal.',
  'audio-capture': 'Kein Mikrofon gefunden.',
  'not-allowed': 'Mikrofon nicht erlaubt (Chrome: Schloss-Symbol → Berechtigungen → Mikrofon).',
  'service-not-allowed': 'Spracherkennung ist in diesem Browser gesperrt.',
  network: 'Die Spracherkennung braucht Internet.',
  'language-not-supported': 'Japanisch wird von der Spracherkennung nicht unterstützt.',
  unsupported: 'Dieser Browser hat keine Spracherkennung (Chrome nutzen).',
};

// ---------- Erkennung ----------
let active = null;
/** Startet die Erkennung. Liefert {done: Promise<string[]> (Alternativen, beste zuerst; [] = nichts gehört), stop()}.
 *  Fehler: Promise wird mit Error (e.code) abgelehnt. */
export function listen({ onInterim, maxMs = 12000 } = {}) {
  if (!SR) { const e = new Error(ERR.unsupported); e.code = 'unsupported'; return { done: Promise.reject(e), stop() {} }; }
  active?.abort();
  const r = new SR();
  r.lang = 'ja-JP';
  r.interimResults = true;
  r.maxAlternatives = 5;
  r.continuous = false;
  active = r;
  let alts = [], interim = '', err = null;
  const done = new Promise((resolve, reject) => {
    r.onresult = (e) => {
      const fin = [];
      let tmp = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) fin.push(res); else tmp += res[0].transcript;
      }
      if (fin.length) {
        const prefix = fin.slice(0, -1).map((x) => x[0].transcript).join('');
        alts = [...fin.at(-1)].map((a) => prefix + a.transcript);
      }
      interim = fin.map((x) => x[0].transcript).join('') + tmp;
      onInterim?.(interim);
    };
    r.onerror = (e) => { err = e.error; };
    r.onend = () => {
      clearTimeout(timer);
      if (active === r) active = null;
      if (!alts.length && interim) alts = [interim];
      if (alts.length || !err || err === 'aborted' || err === 'no-speech') return resolve([...new Set(alts)]);
      const e = new Error(ERR[err] || 'Spracherkennung: ' + err);
      e.code = err;
      reject(e);
    };
    try { r.start(); } catch (e) { reject(e); }
  });
  const timer = setTimeout(() => r.stop(), maxMs);
  return { done, stop: () => r.stop() };
}
export const abortListen = () => { active?.abort(); active = null; };

// ---------- Vergleich ----------
const uniq = (a) => [...new Set(a)];
const isKana = (c) => /[ぁ-ゖー]/.test(c);
const isWild = (c) => /[㐀-䶿一-鿿々〆ヶ0-9]/.test(c);

/** Zieltokens: [{b, r, ruby, alts}] – Furigana-Token als Einheit (Schrift/Lesung), übriges Kana zeichenweise */
export function targetTokens(markup) {
  const out = [];
  for (const t of parse(markup)) {
    if (t.b !== t.r) { out.push({ ...t, alts: uniq([normalize(t.r), normalize(t.b)]).filter(Boolean), len: normalize(t.r).length }); continue; }
    for (const ch of t.b) { const n = normalize(ch); out.push({ b: ch, r: ch, ruby: false, alts: n ? [n] : [], len: n.length }); }
  }
  return out;
}

/** Vergleicht Zielmarkup mit erkanntem Text. → {score, dist, tokens:[{…, st:'ok'|'near'|'bad'|'miss'|''}], ins, rec} */
export function compare(markup, recognized) {
  const tokens = targetTokens(markup).map((t) => ({ ...t, st: '' }));
  const rec = [...normalize(recognized)];
  const m = rec.length;
  // Graph: Knoten 0 = Start; inE[v] = [{u, c, k}] (Zeichen c von Token k). Indexreihenfolge = topologisch.
  const inE = [[]];
  let at = 0;
  tokens.forEach((t, k) => {
    if (!t.alts.length) return;
    const finals = [];
    for (const a of t.alts) {
      let prev = at;
      for (let i = 0; i < a.length - 1; i++) { inE.push([{ u: prev, c: a[i], k }]); prev = inE.length - 1; }
      finals.push({ u: prev, c: a.at(-1), k });
    }
    inE.push(finals);
    at = inE.length - 1;
  });
  const N = inE.length;
  const cost = Array.from({ length: N }, () => new Float64Array(m + 1).fill(Infinity));
  const bp = Array.from({ length: N }, () => new Array(m + 1));
  for (let j = 0; j <= m; j++) { cost[0][j] = j; bp[0][j] = j ? { t: 'ins', u: 0, j: j - 1 } : null; }
  // Pfade (Länge 1–3, nur Kana) die in v enden: für „Kanji schluckt Kana“
  const paths = (v) => {
    const out = [];
    const walk = (node, edges) => {
      for (const e of inE[node]) {
        if (!isKana(e.c)) continue;
        const p = [e, ...edges];
        out.push({ w: e.u, edges: p });
        if (p.length < 3) walk(e.u, p);
      }
    };
    walk(v, []);
    return out;
  };
  for (let v = 1; v < N; v++) {
    const pv = paths(v);
    for (let j = 0; j <= m; j++) {
      let best = Infinity, b = null;
      for (const e of inE[v]) {
        const d = cost[e.u][j] + 1;
        if (d < best) { best = d; b = { t: 'del', u: e.u, j, e }; }
        if (j) {
          const r = rec[j - 1];
          // Kanji/Ziffer gegen anderes Kanji: oft nur andere Schreibung (3人/三人, Homophon) → halbe Kosten
          const c = e.c === r ? 0 : isWild(e.c) && isWild(r) ? 0.5 : 1;
          const s = cost[e.u][j - 1] + c;
          if (s < best) { best = s; b = { t: c === 0 ? 'ok' : c < 1 ? 'near' : 'sub', u: e.u, j: j - 1, e }; }
        }
      }
      if (j) {
        const d = cost[v][j - 1] + 1;
        if (d < best) { best = d; b = { t: 'ins', u: v, j: j - 1 }; }
        if (isWild(rec[j - 1])) for (const p of pv) {
          const d2 = cost[p.w][j - 1] + 0.5;
          if (d2 < best) { best = d2; b = { t: 'eat', u: p.w, j: j - 1, edges: p.edges }; }
        }
      }
      cost[v][j] = best; bp[v][j] = b;
    }
  }
  // Rückverfolgung → Zeichenstatus pro Token
  const marks = tokens.map(() => []);
  let ins = 0, v = N - 1, j = m;
  while (v > 0 || j > 0) {
    const b = bp[v][j];
    if (!b) break;
    if (b.t === 'ins') ins++;
    else if (b.t === 'eat') for (const e of b.edges) marks[e.k].push('near');
    else marks[b.e.k].push(b.t);
    v = b.u; j = b.j;
  }
  tokens.forEach((t, k) => {
    const mk = marks[k];
    if (!t.alts.length) return;
    t.st = mk.every((x) => x === 'ok') ? 'ok' : mk.every((x) => x === 'ok' || x === 'near') ? 'near'
      : mk.every((x) => x === 'del') ? 'miss' : 'bad';
  });
  const len = Math.max(1, tokens.reduce((s, t) => s + t.len, 0));
  const dist = cost[N - 1][m];
  return { score: m ? Math.max(0, 1 - dist / len) : 0, dist, tokens, ins, rec: recognized };
}

/** Bester Treffer über alle Ziele (z. B. Drill-Antworten) und alle Erkennungs-Alternativen */
export function bestMatch(targets, alts) {
  let best = null;
  for (const t of targets) for (const a of alts) {
    const r = compare(t, a);
    if (!best || r.score > best.score) best = { ...r, target: t };
  }
  return best;
}

/** Bewertungsvorschlag: ≥ 0,9 Gut, ≥ 0,7 Schwer, sonst Nochmal */
export const suggest = (score) => (score >= 0.9 ? 3 : score >= 0.7 ? 2 : 1);

/** Zielsatz mit farbig markierten Abweichungen */
export function diffNodes(res) {
  return h('span', { lang: 'ja', class: 'jp diff' }, res.tokens.map((t) =>
    h('span', { class: t.st ? 'd-' + t.st : '' }, toNodes(t.b !== t.r ? `{${t.b}|${t.r}}` : t.b))));
}

// ---------- Aufnahme ----------
/** Startet eine Mikrofon-Aufnahme. → {stop(): Promise<Blob>} */
export async function record() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start();
  let p = null;
  return {
    stop: () => (p ??= new Promise((res) => {
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
      if (rec.state === 'inactive') rec.onstop(); else rec.stop();
    })),
  };
}

let mine = null;
/** Spielt eine eigene Aufnahme ab (Promise endet nach dem Abspielen) */
export function playBlob(blob) {
  stopPlayback();
  stopTts();
  const url = URL.createObjectURL(blob);
  const a = new Audio(url);
  return new Promise((res) => {
    const end = () => { URL.revokeObjectURL(url); if (mine?.a === a) mine = null; res(); };
    mine = { a, end };
    a.onended = a.onerror = end;
    a.play().catch(end);
  });
}
export function stopPlayback() {
  if (!mine) return;
  mine.a.pause();
  mine.end();
}

// ---------- Mikro-Panel ----------
/** Mikrofon-Knopf mit Live-Text und Ergebnis.
 *  targets: Markup-Liste. onResult(res) nach jeder erkannten Antwort, onError(err). → {el, toggle(), busy()} */
export function micPanel(targets, { onResult, onError, showTarget = true } = {}) {
  const btn = h('button', { class: 'mic-btn', 'aria-label': 'Sprechen', onclick: () => toggle() }, '🎤');
  const live = h('p', { class: 'live', lang: 'ja', 'aria-live': 'polite' });
  const out = h('div', { class: 'mic-res' });
  const el = h('div', { class: 'mic' }, btn, live, out);
  let cur = null;

  function toggle() {
    if (cur) { cur.stop(); return; }
    stopTts();
    stopPlayback();
    out.replaceChildren();
    live.textContent = 'Ich höre zu …';
    live.classList.add('muted');
    btn.classList.add('on');
    btn.setAttribute('aria-label', 'Aufnahme beenden');
    cur = listen({ onInterim: (t) => { live.classList.remove('muted'); live.textContent = t; } });
    cur.done.then((alts) => {
      if (!alts.length) { live.textContent = ERR['no-speech']; live.classList.add('muted'); return; }
      const res = bestMatch(targets, alts);
      live.textContent = '';
      const pct = Math.round(res.score * 100);
      const cls = res.score >= 0.9 ? 'good' : res.score >= 0.7 ? 'warn' : 'bad';
      out.replaceChildren(
        h('div', { class: 'score ' + cls }, `${pct} %`),
        showTarget ? diffNodes(res) : null,
        h('p', { class: 'muted small' }, 'Erkannt: ', h('span', { lang: 'ja' }, res.rec)));
      onResult?.(res);
    }).catch((e) => {
      live.textContent = e.message;
      live.classList.add('muted');
      onError?.(e);
    }).finally(() => {
      cur = null;
      btn.classList.remove('on');
      btn.setAttribute('aria-label', 'Sprechen');
    });
  }
  return { el, toggle, busy: () => !!cur };
}
