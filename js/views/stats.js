// Statistik: Streak, Lernzeit 30 Tage, Vorschau 7 Tage, Trefferquote, Kartenbestand, Problemkarten.
import { h, jp } from '../ui.js';
import { history, forecast, cardCounts, streak, goal, dayKey, shiftDay } from '../plan.js';
import { item, splitId } from '../content.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  el.append(...kids.filter(Boolean));
  return el;
};

/** Säulendiagramm, eine Reihe. Tooltip pro Säule über <title>, Trefferfläche = ganze Spalte. */
function bars(vals, tips, { ref = null, labels = [] } = {}) {
  const W = 320, H = 120, top = 14, base = H - 18, n = vals.length;
  const max = Math.max(1, ref || 0, ...vals);
  const cw = W / n, bw = Math.max(2, cw - 2);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  const y = (v) => base - (v / max) * (base - top);
  svg.append(s('line', { x1: 0, x2: W, y1: base, y2: base, class: 'axis' }));
  vals.forEach((v, i) => {
    const x = i * cw + (cw - bw) / 2;
    const g = s('g', {}, s('title', {}, tips[i]));
    g.append(s('rect', { x: i * cw, y: top, width: cw, height: base - top, class: 'hit' }));
    if (v > 0) {
      const yt = y(v), r = Math.min(4, bw / 2, base - yt);
      g.append(s('path', { class: 'col', d: `M${x},${base}V${yt + r}Q${x},${yt} ${x + r},${yt}H${x + bw - r}Q${x + bw},${yt} ${x + bw},${yt + r}V${base}Z` }));
    }
    svg.append(g);
  });
  if (ref) {
    svg.append(s('line', { x1: 0, x2: W, y1: y(ref), y2: y(ref), class: 'ref' }),
      s('text', { x: W - 2, y: y(ref) - 3, 'text-anchor': 'end', class: 'lbl' }, `Ziel ${ref}`));
  }
  for (const [i, t, anchor] of labels) svg.append(s('text', { x: i * cw + cw / 2, y: H - 4, 'text-anchor': anchor || 'middle', class: 'lbl' }, t));
  return svg;
}

const dm = (k) => { const [, m, d] = k.split('-'); return `${+d}.${+m}.`; };
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const tile = (val, label) => h('div', { class: 'stat' }, h('b', {}, val), h('small', { class: 'muted' }, label));

export async function render(root) {
  const [hist, fc, cc, st] = await Promise.all([history(30), forecast(7), cardCounts(), streak()]);
  const gl = goal();
  const mins = hist.map((d) => Math.round(d.ms / 60000));
  const vals = gl.type === 'min' ? mins : hist.map((d) => d.count);
  const unit = gl.type === 'min' ? 'Min' : 'Karten';
  const rev = hist.reduce((a, d) => a + d.rev, 0), ok = hist.reduce((a, d) => a + d.ok, 0);
  const active = hist.filter((d) => d.count || d.ms).length;
  const totalMin = mins.reduce((a, b) => a + b, 0);

  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => i === 0 ? 'heute' : WD[new Date(shiftDay(dayKey(), i) + 'T12:00').getDay()]);

  const TY = { h: 'Hören', s: 'Sprechen', l: 'Lesen' };
  const types = Object.keys(cc.byType).sort();

  root.append(
    h('h2', {}, 'Statistik'),
    h('div', { class: 'stats' },
      tile(`🔥 ${st.cur}`, `Streak (bester: ${st.best})`),
      tile(String(cc.words), 'Wörter in Wiederholung'),
      tile(rev ? Math.round(ok / rev * 100) + ' %' : '–', `Trefferquote 30 T (${rev} Wdh.)`),
      tile(`${totalMin} Min`, `Lernzeit 30 T · ${active} Tage aktiv`)),

    h('h3', {}, `Lernzeit – letzte 30 Tage (${unit})`),
    h('div', { class: 'card' },
      bars(vals, hist.map((d, i) => `${dm(d.k)}: ${mins[i]} Min · ${d.count} Karten`), {
        ref: gl.n, labels: [[0, dm(hist[0].k), 'start'], [29, 'heute', 'end']] }),
      h('details', {}, h('summary', {}, 'Als Tabelle'),
        h('table', { class: 'tbl' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Tag'), h('th', {}, 'Min'), h('th', {}, 'Karten'), h('th', {}, 'Gewusst'))),
          h('tbody', {}, hist.slice().reverse().filter((d) => d.count || d.ms).map((d) =>
            h('tr', {}, h('td', {}, dm(d.k)), h('td', {}, String(Math.round(d.ms / 60000))), h('td', {}, String(d.count)),
              h('td', {}, d.rev ? Math.round(d.ok / d.rev * 100) + ' %' : '–'))))))),

    h('h3', {}, 'Fällig – nächste 7 Tage'),
    h('div', { class: 'card' },
      bars(fc, fc.map((n, i) => `${days[i]}: ${n} Karten`), { labels: days.map((d, i) => [i, d]) })),

    h('h3', {}, 'Karten'),
    h('div', { class: 'card' }, types.length
      ? h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Neu'), h('th', {}, 'Lernen'), h('th', {}, 'Jung'), h('th', {}, 'Reif'))),
        h('tbody', {}, types.map((t) => { const r = cc.byType[t]; return h('tr', {}, h('th', {}, TY[t] || t),
          ...[r.neu, r.lern, r.jung, r.reif].map((v) => h('td', {}, String(v)))); })))
      : h('p', { class: 'muted' }, 'Noch keine Karten gelernt.'),
    h('p', { class: 'muted small' }, 'Jung = Stabilität unter 21 Tagen, reif = ab 21 Tagen.')),

    h('h3', {}, `Problemkarten (${cc.leeches.length})`),
    h('div', { class: 'card' }, cc.leeches.length
      ? [h('ul', { class: 'plain' }, cc.leeches.slice(0, 20).map((c) => {
          const [cid, ty] = splitId(c.id); const it = item(cid);
          return h('li', {}, jp(it.jp || it.k || it.p || cid, { cls: 'jp sm' }), ' ', h('span', { class: 'muted' }, `${it.de || it.pDe || ''} · ${TY[ty] || ty} · ${c.laps}× vergessen`));
        })),
        h('a', { class: 'btn primary', href: '#/review/leech' }, 'Übungsrunde starten')]
      : h('p', { class: 'muted' }, 'Keine – Karten mit 4 oder mehr Fehlern erscheinen hier.')),
  );
}
