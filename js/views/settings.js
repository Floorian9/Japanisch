import { h, jp, prefs, setPref, toast } from '../ui.js';
import { canListen, micPanel, ERR } from '../speech.js';
import { exportBackup, importBackup } from '../db.js';
import { refreshCtx, session } from '../plan.js';
import { item, splitId, loadAll } from '../content.js';
import { hira2kata } from '../ja.js';
import { getTts, setTts, MODELS, speak, estimate, preload, cacheStats, clearCache, listVoices } from '../tts.js';
import { CONFIG } from '../../config.js';

const sel = (key, label, opts, num = false) => {
  const s = h('select', { 'aria-label': label, onchange: async () => { await setPref(key, num ? +s.value : s.value); await refreshCtx(); } },
    opts.map(([v, t]) => h('option', { value: v, selected: String(prefs[key]) === String(v) }, t)));
  return s;
};
const row = (label, ctl) => h('div', { class: 'row' }, h('span', {}, label), ctl);

async function doExport() {
  const data = await exportBackup();
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `japanisch-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Backup exportiert');
}

async function doImport(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!confirm('Alle aktuellen Karten, Verläufe und Einstellungen werden durch das Backup ersetzt. Fortfahren?')) return;
    await importBackup(data);
    toast('Backup importiert – App wird neu geladen');
    setTimeout(() => location.reload(), 800);
  } catch (e) { toast('Import fehlgeschlagen: ' + e.message); }
}

// ---------- Sprachausgabe ----------
const fmtMB = (b) => (b / 1048576).toFixed(1) + ' MB';

/** Alle Texte, die zu den Karten einer Sitzung vorgelesen werden können */
function textsOf(cards) {
  const out = [];
  for (const c of cards) {
    const it = item(splitId(c.id)[0]);
    if (!it) continue;
    if (it.jp) out.push(it.jp);
    if (it.ex) out.push(it.ex);
    if (it.p) out.push(it.p);
    if (Array.isArray(it.a)) out.push(...it.a);
  }
  return out;
}

/** Kanji-Beispielwörter wie in views/kanji.js: "{駅員|えきいん} Bahnhofspersonal、…" → [[Wort, Deutsch]] */
const kanjiWords = (bsp) => (bsp || '').split('、').map((s) => s.trim()).filter(Boolean)
  .map((s) => { const i = s.indexOf(' '); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)]; });

/** Alle Texte des Kurses, so wie die Ansichten sie abspielen (gleicher Text → gleicher Cache-Eintrag). */
async function courseTexts() {
  const out = [];
  for (const { items } of await loadAll()) for (const it of items) {
    if (it.ty === 'vocab') out.push(it.jp, it.ex);
    else if (it.ty === 'drill') out.push(it.p, ...(it.a || []));
    else if (it.ty === 'kanji') out.push(...kanjiWords(it.bsp).map(([w]) => w));
    else if (it.ty === 'dialog') out.push(...(it.l || []).map((l) => l[1]));
    else if (it.ty === 'grammar') {
      out.push(...(it.x || []).map((x) => x[0]));
      for (const q of it.q || []) {
        if (q[0] === 'c') out.push(q[1].replace('＿', q[2][q[3]]));
        else if (q[0] === 'o') out.push(q[1].join(''));
      }
    }
  }
  try {
    const kana = await (await fetch('data/kana.json')).json();
    for (const g of kana.g || []) for (const [hi] of g.c || []) {
      if (g.only !== 'k') out.push(hi);
      if (g.only !== 'h') out.push(hira2kata(hi));
    }
  } catch {}
  try {
    let mp = await (await fetch('data/minpairs.json')).json();
    if (!Array.isArray(mp)) mp = mp.d || [];
    for (const p of mp) out.push(p[0], p[1]);
  } catch {}
  return out.filter(Boolean);
}

async function ttsSection() {
  const c = await getTts();
  const status = h('p', { class: 'muted small' });
  const key = h('input', { type: 'password', placeholder: 'API-Key', value: c.apiKey, autocomplete: 'off', 'aria-label': 'ElevenLabs API-Key',
    onchange: async () => { await setTts({ apiKey: key.value.trim() }); refresh(); } });
  const voice = h('select', { 'aria-label': 'Stimme', onchange: async () => { await setTts({ voiceId: voice.value }); refresh(); } });
  const setVoices = (vs) => {
    const list = vs.some((v) => v.id === c.voiceId) || !c.voiceId ? vs : [{ id: c.voiceId, name: c.voiceId }, ...vs];
    voice.replaceChildren(h('option', { value: '' }, '– Stimme wählen –'),
      ...list.map((v) => h('option', { value: v.id, selected: v.id === c.voiceId }, v.name + (v.lang ? ` (${v.lang})` : ''))));
  };
  setVoices([]);
  const model = h('select', { 'aria-label': 'Modell', onchange: async () => { await setTts({ model: model.value }); refresh(); } },
    MODELS.map(([v, t]) => h('option', { value: v, selected: v === c.model }, t)));
  const bar = h('progress', { hidden: true, max: 1, value: 0 });

  async function refresh() {
    const s = await cacheStats();
    status.textContent = (c.apiKey && c.voiceId ? 'ElevenLabs aktiv. ' : 'Ohne Key und Stimme spricht die Geräte-Stimme. ')
      + `Cache: ${s.n} Clips, ${s.chars} Zeichen, ${fmtMB(s.bytes)}.`;
  }
  refresh();

  const loadVoices = async () => {
    if (!c.apiKey) return toast('Erst den API-Key eintragen');
    try { setVoices(await listVoices(c.apiKey)); toast('Stimmen geladen'); }
    catch (e) { toast('Stimmen laden fehlgeschlagen: ' + e.message + ' (Key ohne Recht „Stimmen lesen“? Dann Voice-ID in config.js voiceId eintragen)'); }
  };
  const test = async () => { await speak('{日本語|にほんご}を{勉強|べんきょう}します。'); refresh(); };

  // Vorladen: heute (Karten der Tagessitzung) oder ganzer Kurs. Nur Fehlendes kostet Credits → jederzeit fortsetzbar.
  let ctl = null, lock = null;
  const credits = (n) => (c.model.includes('flash') ? Math.ceil(n / 2) : n).toLocaleString('de-DE');
  const pre = (btn, label, getTexts, what) => async () => {
    if (ctl) { if (btn.dataset.run) ctl.abort(); return; }
    if (!c.apiKey || !c.voiceId) return toast('Key und Stimme fehlen');
    btn.textContent = 'Zähle …';
    const texts = await getTexts();
    const e = await estimate(texts);
    btn.textContent = label;
    if (!e.todo) return toast(`Alles schon gespeichert (${e.n} Texte)`);
    if (!confirm(`${what}: ${e.todo} von ${e.n} Texten fehlen noch, ${e.chars.toLocaleString('de-DE')} Zeichen ≈ ${credits(e.chars)} Credits.\n`
      + 'Stimme und Modell danach nicht mehr wechseln, sonst wird neu erzeugt. Bildschirm bleibt an; Abbrechen und später Fortsetzen ist kostenlos. Jetzt laden?')) return;
    ctl = new AbortController();
    btn.dataset.run = '1';
    btn.textContent = 'Abbrechen';
    bar.hidden = false; bar.value = 0;
    try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    try {
      const r = await preload(texts, (d, t, f) => { bar.value = d / t; status.textContent = `Lade … ${d} / ${t}` + (f ? ` (${f} Fehler)` : ''); }, ctl.signal);
      toast(ctl.signal.aborted ? 'Vorladen angehalten – später fortsetzen' : r.failed ? `Fertig, ${r.failed} Texte fehlgeschlagen – nochmal starten` : 'Vorladen fertig');
    } catch (err) { toast('Vorladen abgebrochen: ' + err.message); }
    lock?.release().catch(() => {}); lock = null;
    ctl = null; delete btn.dataset.run; bar.hidden = true; btn.textContent = label;
    refresh();
  };
  const btnPre = h('button', { class: 'btn' }, 'Heutige Karten vorladen');
  btnPre.onclick = pre(btnPre, 'Heutige Karten vorladen', async () => textsOf(await session('daily')), 'Heutige Karten');
  const btnAll = h('button', { class: 'btn' }, 'Ganzen Kurs vorladen');
  btnAll.onclick = pre(btnAll, 'Ganzen Kurs vorladen', courseTexts, 'Ganzer Kurs');

  return [
    h('h3', {}, 'Sprachausgabe'),
    h('div', { class: 'card' },
      row('API-Key', key),
      row('Stimme', voice),
      row('Modell', model),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: loadVoices }, 'Stimmen laden'),
        h('button', { class: 'btn', onclick: test }, 'Testen')),
      h('div', { class: 'row' }, btnPre, btnAll),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: async () => { if (confirm('Gespeicherte Audio-Clips löschen? Neues Abspielen kostet wieder Credits.')) { await clearCache(); refresh(); } } }, 'Cache leeren')),
      bar, status),
    h('p', { class: 'muted small' }, 'Der Key bleibt nur auf diesem Gerät (IndexedDB, nicht im Backup). Am besten einen eigenen Key nur mit Text-to-Speech-Recht und Credit-Limit anlegen. Jeder Text wird nur einmal erzeugt und dann aus dem Cache gespielt; „Langsam“ nutzt dieselbe Aufnahme.'),
  ];
}

// ---------- Sprechen ----------
function speechSection() {
  const ok = canListen();
  const test = h('div', {});
  const openTest = () => {
    const sample = '{日本語|にほんご}を{勉強|べんきょう}します。';
    const mic = micPanel([sample]);
    test.replaceChildren(h('p', { class: 'small' }, 'Sag: ', jp(sample, { romaji: true, cls: 'jp sm' })), mic.el);
    mic.toggle();
  };
  return [
    h('h3', {}, 'Sprechen'),
    h('div', { class: 'card' },
      row('Spracherkennung', sel('speech', 'Spracherkennung', [['on', 'An'], ['off', 'Aus (Selbstbewertung)']])),
      h('div', { class: 'row' }, h('span', { class: 'muted small' }, ok ? 'Im Browser verfügbar.' : ERR.unsupported),
        ok ? h('button', { class: 'btn', onclick: openTest }, 'Mikro testen') : null),
      test),
    h('p', { class: 'muted small' }, 'Chrome schickt die Sprache zur Erkennung meist an Google-Server (Internet nötig). Geprüft wird die Verständlichkeit, nicht der Tonhöhenakzent. Die vorgeschlagene Bewertung lässt sich immer überschreiben. Shadowing-Aufnahmen bleiben nur im Speicher.'),
  ];
}

export async function render(root) {
  const file =h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: () => doImport(file.files[0]) });
  root.append(
    h('h2', {}, 'Einstellungen'),
    h('div', { class: 'card' },
      row('Design', sel('theme', 'Design', [['auto', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']])),
      row('Furigana', sel('furigana', 'Furigana', [['on', 'An'], ['unknown', 'Nur unbekannte Kanji'], ['off', 'Aus']])),
      row('Romaji', sel('romaji', 'Romaji', [['auto', 'Automatisch'], ['on', 'Immer'], ['off', 'Aus']]))),
    h('p', { class: 'muted small' }, 'Romaji automatisch: sichtbar, solange die Kana unter 80 % beherrscht sind oder eine Karte weniger als 3 Wiederholungen hat. „Nur unbekannte Kanji“: Furigana verschwinden, sobald die Kanji-Karte 21 Tage stabil ist.'),
    h('h3', {}, 'Lernen'),
    h('div', { class: 'card' },
      row('Neue Karten pro Tag', sel('newPerDay', 'Neue Karten pro Tag', [0, 5, 10, 15, 20, 30].map((n) => [n, String(n)]), true)),
      row('Tagesziel', sel('goal', 'Tagesziel', [['min:10', '10 Min'], ['min:15', '15 Min'], ['min:20', '20 Min'], ['min:30', '30 Min'],
        ['cards:30', '30 Karten'], ['cards:50', '50 Karten'], ['cards:100', '100 Karten']])),
      row('Zielretention', sel('retention', 'Zielretention', [[0.8, '80 %'], [0.85, '85 %'], [0.9, '90 % (Standard)'], [0.95, '95 %']], true))),
    h('p', { class: 'muted small' }, 'Höhere Retention = mehr Wiederholungen, dafür seltener vergessen. Der Streak zählt Tage mit erreichtem Tagesziel.'),
    ...await ttsSection(),
    ...speechSection(),
    h('h3', {}, 'Backup'),
    h('div', { class: 'card' },
      h('p', { class: 'muted' }, 'Enthält Karten, Verlauf und Einstellungen – ohne Audio und ohne API-Key.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: doExport }, 'Exportieren'),
        h('button', { class: 'btn', onclick: () => file.click() }, 'Importieren'), file)),
    h('p', { class: 'muted' }, 'Version ' + CONFIG.version),
  );
}
