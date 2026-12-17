// Kanji (#/kanji, #/kanji/<id>): Raster nach Paket, Farbe = Lernstand der Lesekarte; Detail mit Lesungen, Merkhilfe, Wörtern.
import { h, jp, showRomaji } from '../ui.js';
import { loadAll, NEW_TYPE } from '../content.js';
import { addCards } from '../plan.js';
import { NEW } from '../srs.js';
import { speak } from '../tts.js';
import { stateOf, cardMap } from './vocab.js';
import { strokeWidget } from './strokes.js';

/** "{駅員|えきいん} Bahnhofspersonal、…" → [[jp, de], …] */
function words(bsp) {
  return (bsp || '').split('、').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf(' ');
    return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
  });
}

async function list(root) {
  const packs = await loadAll(['kanji']);
  const cards = await cardMap();
  root.append(h('h2', {}, 'Kanji'));
  const total = packs.reduce((n, p) => n + p.items.length, 0);
  if (!total) { root.append(h('div', { class: 'card muted' }, 'Noch keine Kanji-Pakete vorhanden.')); return; }
  const q = h('input', { type: 'text', placeholder: 'Suchen (Zeichen, Lesung, Deutsch)', 'aria-label': 'Suchen', autocomplete: 'off' });
  const out = h('div', {});
  root.append(h('div', { class: 'filters' }, q),
    h('p', { class: 'muted small' }, `${total} Kanji · Farbe zeigt den Lernstand (grau = noch keine Karte)`), out);
  const norm = (s) => s.toLowerCase();
  function draw() {
    const term = norm(q.value.trim());
    out.replaceChildren(...packs.map(({ p, items }) => {
      const hit = items.filter((k) => !term || norm([k.k, k.on, k.kun, k.de].join(' ')).includes(term));
      if (!hit.length) return null;
      return h('div', {}, h('h3', {}, p.t),
        h('div', { class: 'kcs' }, hit.map((k) => h('a', {
          class: 'kc ' + stateOf(cards.get(k.id + ':' + NEW_TYPE.kanji)).cls, href: '#/kanji/' + k.id, lang: 'ja',
          'aria-label': k.k + ' – ' + k.de, style: 'text-decoration:none;font-size:1.4rem',
        }, k.k))));
    }));
    if (!out.childElementCount) out.append(h('p', { class: 'muted center' }, 'Nichts gefunden.'));
  }
  q.addEventListener('input', draw);
  draw();
}

async function detail(root, id) {
  const all = (await loadAll(['kanji'])).flatMap(({ items }) => items);
  const i = all.findIndex((k) => k.id === id);
  if (i < 0) { root.append(h('div', { class: 'card' }, 'Kanji nicht gefunden. ', h('a', { href: '#/kanji' }, 'Zur Liste'))); return; }
  const k = all[i];
  const cid = k.id + ':' + NEW_TYPE.kanji;
  const card = (await cardMap()).get(cid);
  const stt = stateOf(card);
  const rom = showRomaji(0);
  const strokes = await strokeWidget(k.k);
  const nav = (o, label) => o ? h('a', { class: 'btn', href: '#/kanji/' + o.id, lang: 'ja' }, label) : h('span', {});
  const add = h('div', {}, card ? null : h('button', { class: 'btn', onclick: async () => {
    await addCards([cid]);
    add.replaceChildren(h('span', { class: 'muted small' }, '✓ Karte angelegt – kommt bei den neuen Karten.'));
  } }, 'Als Karte anlegen'));
  root.append(
    h('p', {}, h('a', { href: '#/kanji' }, '‹ Kanji')),
    h('div', { class: 'card center' },
      h('div', { lang: 'ja', style: 'font-size:6rem;line-height:1.2' }, k.k),
      h('p', { class: 'de big' }, k.de),
      h('p', {}, h('span', { class: 'badge' }, stt.label), k.u ? h('span', { class: 'badge', style: 'margin-left:6px' }, '⚠ unsicher') : null)),
    h('div', { class: 'card' },
      h('p', {}, h('b', {}, 'On: '), h('span', { lang: 'ja' }, k.on || '–')),
      h('p', {}, h('b', {}, 'Kun: '), h('span', { lang: 'ja' }, k.kun || '–')),
      k.merk ? h('p', {}, h('b', {}, 'Merkhilfe: '), k.merk) : null),
    strokes ? h('div', { class: 'card' }, h('h3', { style: 'margin-top:0' }, 'Strichfolge'), strokes) : null,
    h('h3', {}, 'Wörter'),
    h('div', { class: 'card' }, words(k.bsp).map(([w, de]) =>
      h('div', { class: 'rv-exline' }, h('div', {}, jp(w, { romaji: rom }), h('small', { class: 'muted' }, de)),
        h('button', { class: 'btn icon sm', 'aria-label': 'Anhören', onclick: () => speak(w) }, '🔊')))),
    add,
    h('div', { class: 'row-btns', style: 'justify-content:space-between' }, nav(all[i - 1], '‹ ' + (all[i - 1]?.k || '')), nav(all[i + 1], (all[i + 1]?.k || '') + ' ›')),
    h('p', { class: 'muted small' }, 'Strichdaten: KanjiVG © Ulrich Apel u. a., Lizenz CC BY-SA 3.0 (kanjivg.tagaini.net). Das Nachzeichnen prüft nur grob (Form, Richtung, Lage), es ist kein Handschrift-Erkenner.'));
}

export async function render(root, args = []) {
  return args[0] ? detail(root, args[0]) : list(root);
}
