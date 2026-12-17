// Wörter (#/vocab): Suche, Themenfilter, Lernstand je Wort; Zeile aufklappen → Beispielsatz, Audio, Karte anlegen.
import { h, jp, showRomaji } from '../ui.js';
import { loadAll, NEW_TYPE } from '../content.js';
import { getAll } from '../db.js';
import { addCards } from '../plan.js';
import { NEW, LEARN, RELEARN } from '../srs.js';
import { speak } from '../tts.js';
import { surface, reading, kata2hira } from '../ja.js';

const THEMES = {
  bahn: 'Bahn & Verkehr', weg: 'Weg & Richtung', ort: 'Orte', essen: 'Essen & Trinken', laden: 'Einkaufen & Alltag',
  zahl: 'Zahlen', zeit: 'Zeit', person: 'Personen', frage: 'Fragewörter', verb: 'Verben', adj: 'Adjektive',
  wetter: 'Wetter & Natur', koerper: 'Körper & Gesundheit', hotel: 'Hotel', farbe: 'Farben', familie: 'Familie', tier: 'Tiere',
};
export const themeName = (t) => THEMES[t] || (t.startsWith('satz-') ? 'Sätze: ' + t.slice(5) : t);

/** Lernstand einer Karte → {key, label, cls} (cls passt zu .kc.b1–b3) */
export function stateOf(card) {
  if (!card) return { key: 'none', label: 'noch nicht angelegt', cls: '' };
  const st = card.st || NEW;
  if (st === NEW) return { key: 'neu', label: 'neu', cls: 'b1' };
  if (st === LEARN || st === RELEARN) return { key: 'lern', label: 'lernt', cls: 'b1' };
  return card.s >= 21 ? { key: 'sicher', label: 'sicher', cls: 'b3' } : { key: 'jung', label: 'im Training', cls: 'b2' };
}

export async function cardMap() {
  return new Map((await getAll('cards')).map((c) => [c.id, c]));
}

const norm = (s) => kata2hira(s).toLowerCase();
const PAGE = 60;

export async function render(root) {
  const packs = await loadAll(['vocab']);
  const words = packs.flatMap(({ items }) => items);
  const cards = await cardMap();
  const rom = showRomaji(0);
  root.append(h('h2', {}, 'Wörter'));
  if (!words.length) { root.append(h('div', { class: 'card muted' }, 'Noch keine Wortpakete vorhanden.')); return; }

  const themes = [...new Set(words.map((w) => w.t))];
  const q = h('input', { type: 'text', placeholder: 'Suchen (Japanisch oder Deutsch)', 'aria-label': 'Suchen', autocomplete: 'off' });
  const th = h('select', { 'aria-label': 'Thema' }, h('option', { value: '' }, 'Alle Themen'),
    themes.map((t) => h('option', { value: t }, themeName(t))));
  const stSel = h('select', { 'aria-label': 'Lernstand' }, [['', 'Jeder Stand'], ['none', 'Noch nicht angelegt'], ['neu', 'Neu'], ['lern', 'Lernt'], ['jung', 'Im Training'], ['sicher', 'Sicher']]
    .map(([v, l]) => h('option', { value: v }, l)));
  const info = h('p', { class: 'muted small' });
  const list = h('div', { class: 'card steps' });
  const more = h('div', { class: 'row-btns' });
  root.append(h('div', { class: 'filters' }, q, th, stSel), info, list, more);

  let shown = PAGE;
  let hits = [];
  const key = (w) => norm(surface(w.jp) + ' ' + reading(w.jp) + ' ' + w.de);

  function row(w) {
    const card = cards.get(w.id + ':' + NEW_TYPE.vocab);
    const stt = stateOf(card);
    const body = h('div', { class: 'vbody' });
    const det = h('details', { class: 'vrow' },
      h('summary', { class: 'step' },
        h('span', { class: 'grow' }, jp(w.jp, { cls: 'jp sm', romaji: rom }), h('small', { class: 'muted' }, w.de)),
        h('span', { class: 'badge' + (stt.key === 'sicher' ? ' new' : '') }, stt.key === 'none' ? '–' : stt.label)),
      body);
    det.addEventListener('toggle', () => {
      if (!det.open || body.childElementCount) return;
      body.append(
        h('div', { class: 'row-btns', style: 'justify-content:flex-start;margin:0 0 8px' },
          h('button', { class: 'btn icon sm', 'aria-label': 'Anhören', onclick: () => speak(w.jp) }, '🔊'),
          h('button', { class: 'btn sm', onclick: () => speak(w.jp, { rate: 0.75 }) }, 'langsam')),
        w.ex ? h('div', { class: 'rv-exline' }, h('div', {}, jp(w.ex, { romaji: rom }), h('small', { class: 'muted' }, w.exDe || '')),
          h('button', { class: 'btn icon sm', 'aria-label': 'Beispiel anhören', onclick: () => speak(w.ex) }, '🔊')) : null,
        h('p', { class: 'muted small' }, themeName(w.t) + ' · Rang ≈ ' + w.r + (w.u ? ' · ⚠ unsicher, bitte gegenprüfen' : '')),
        card ? null : h('button', { class: 'btn', onclick: async (e) => {
          await addCards([w.id + ':' + NEW_TYPE.vocab]);
          cards.set(w.id + ':' + NEW_TYPE.vocab, { id: w.id + ':' + NEW_TYPE.vocab, st: NEW });
          e.target.replaceWith(h('span', { class: 'muted small' }, '✓ Karte angelegt – kommt bei den neuen Karten.'));
        } }, 'Als Karte anlegen'));
    });
    return det;
  }

  function draw() {
    const term = norm(q.value.trim());
    hits = words.filter((w) => (!th.value || w.t === th.value)
      && (!stSel.value || stateOf(cards.get(w.id + ':' + NEW_TYPE.vocab)).key === stSel.value)
      && (!term || key(w).includes(term)));
    info.textContent = `${hits.length} von ${words.length} Wörtern`;
    list.replaceChildren(...hits.slice(0, shown).map(row));
    if (!hits.length) list.replaceChildren(h('p', { class: 'muted center' }, 'Nichts gefunden.'));
    more.replaceChildren(hits.length > shown
      ? h('button', { class: 'btn', onclick: () => { shown += PAGE; draw(); } }, `Mehr anzeigen (${hits.length - shown})`) : '');
  }
  for (const el of [q, th, stSel]) el.addEventListener(el === q ? 'input' : 'change', () => { shown = PAGE; draw(); });
  draw();
}
