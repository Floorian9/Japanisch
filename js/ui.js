// DOM-Helfer und wiederverwendbare Komponenten.
import { kvGet, kvSet } from './db.js';
import { toNodes, romajiOf, isKanji } from './ja.js';
import { CONFIG } from '../config.js';

/** h('div', {class:'x', onclick: fn}, 'text', child, …) */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

// ---- Einstellungen (IndexedDB kv "prefs") ----
// furigana: on | unknown | off   romaji: auto | on | off   goal: "min:20" | "cards:50"
export const prefs = { theme: 'auto', furigana: 'on', romaji: 'auto', newPerDay: CONFIG.newPerDay, retention: CONFIG.retention, goal: 'min:20', speech: 'on' };
/** Laufzeit-Kontext: Kana-Beherrschung 0–1, bekannte Kanji (plan.refreshCtx) */
export const ctx = { kana: 0, known: new Set() };

export async function loadPrefs() {
  Object.assign(prefs, await kvGet('prefs', {}));
  if (prefs.romaji === true) prefs.romaji = 'auto';
  if (prefs.romaji === false) prefs.romaji = 'off';
  applyPrefs();
}
/** Romaji zeigen? auto: solange Kana < 80 % beherrscht oder Karte < 3 Wiederholungen */
export const showRomaji = (reps = 0) =>
  prefs.romaji === 'on' || (prefs.romaji === 'auto' && (ctx.kana < 0.8 || reps < 3));
export async function setPref(k, v) {
  prefs[k] = v;
  await kvSet('prefs', { ...prefs });
  applyPrefs();
}
export function applyPrefs() {
  const root = document.documentElement;
  if (prefs.theme === 'auto') root.removeAttribute('data-theme');
  else root.dataset.theme = prefs.theme;
  document.body.classList.toggle('no-furi', prefs.furigana === 'off');
  document.body.classList.toggle('no-romaji', prefs.romaji === 'off');
}

// ---- Komponenten ----
/** Japanischer Text mit Furigana-Markup; lang="ja" immer gesetzt. withRomaji → Romaji-Zeile darunter. */
export function jp(text, { romaji = false, cls = 'jp' } = {}) {
  const line = h('span', { lang: 'ja', class: cls });
  const known = prefs.furigana === 'unknown' ? (b) => [...b].every((c) => !isKanji(c) || ctx.known.has(c)) : null;
  line.append(toNodes(text, known));
  if (!romaji) return line;
  return h('div', {}, line, h('span', { class: 'romaji' }, romajiOf(text)));
}

export function toast(msg, action) {
  const t = document.getElementById('toast');
  t.replaceChildren(h('span', {}, msg));
  if (action) t.append(h('button', { onclick: () => { t.hidden = true; action.fn(); } }, action.label));
  t.hidden = false;
  if (!action) setTimeout(() => { t.hidden = true; }, 3000);
}

export const placeholder = (title, text) =>
  h('div', {}, h('h2', {}, title), h('div', { class: 'card muted' }, text));
