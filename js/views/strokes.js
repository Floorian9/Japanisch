// Strichfolge: Animation, Schritt für Schritt und tolerantes Nachzeichnen.
// Daten: data/strokes.json {zeichen: [SVG-Pfad je Strich]} aus KanjiVG (CC BY-SA 3.0), Koordinaten 109 × 109.
import { h } from '../ui.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
let dataP = null;
const load = () => (dataP ??= fetch('data/strokes.json').then((r) => r.json()).catch(() => ({})));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Punktfolge gleichmäßig nach Bogenlänge auf n Punkte bringen */
function resample(pts, n) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1] || 1;
  const out = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const t = (total * k) / (n - 1);
    while (j < pts.length - 1 && cum[j] < t) j++;
    const seg = cum[j] - cum[j - 1] || 1;
    const f = Math.min(1, Math.max(0, (t - cum[j - 1]) / seg));
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * f, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * f]);
  }
  return out;
}
const meanDist = (a, b) => a.reduce((s, p, i) => s + dist(p, b[i]), 0) / a.length;

/** Toleranzen in KanjiVG-Einheiten (von 109): Form, Start-/Endpunkt */
const TOL = { shape: 17, end: 26 };

/** → Element oder null, wenn das Zeichen keine Daten hat */
export async function strokeWidget(ch) {
  const strokes = (await load())[ch];
  if (!strokes) return null;
  const n = strokes.length;
  const svg = el('svg', { viewBox: '0 0 109 109', class: 'strokesvg', role: 'img', 'aria-label': `Strichfolge von ${ch}, ${n} Striche` },
    el('path', { d: 'M54.5 4V105M4 54.5H105', class: 'sgrid' }));
  const paths = strokes.map((d) => {
    const p = el('path', { d, pathLength: '1', class: 'sp' });
    svg.append(p);
    return p;
  });
  const user = el('path', { d: '', class: 'suser' });
  svg.append(user);
  const info = h('p', { class: 'muted center', 'aria-live': 'polite' });
  const box = h('div', { class: 'strokebox' });
  let mode = 'view', k = n, token = 0, tr = null;

  const paint = () => paths.forEach((p, i) => {
    p.style.transition = 'none';
    p.style.strokeDashoffset = '0';
    p.style.opacity = '1';
    p.setAttribute('class', 'sp ' + (i < k ? (mode === 'view' && i === k - 1 ? 'cur' : 'done') : 'ghost'));
  });
  const stepInfo = () => { info.textContent = mode === 'trace' ? '' : `Strich ${k} von ${n}`; };
  const stop = () => { token++; };

  async function play() {
    stop(); mode = 'view'; const my = token;
    for (const p of paths) { p.style.transition = 'none'; p.style.strokeDashoffset = '1'; p.style.opacity = '0'; p.setAttribute('class', 'sp cur'); }
    for (let i = 0; i < n; i++) {
      await sleep(120);
      if (my !== token || !svg.isConnected) return;
      info.textContent = `Strich ${i + 1} von ${n}`;
      paths[i].style.opacity = '1';
      paths[i].style.transition = 'stroke-dashoffset .7s linear';
      paths[i].style.strokeDashoffset = '0';
      await sleep(720);
      if (my !== token) return;
      paths[i].setAttribute('class', 'sp done');
    }
    k = n; paint(); stepInfo();
  }
  const step = (d) => { stop(); mode = 'view'; k = Math.min(n, Math.max(0, k + d)); paint(); stepInfo(); };

  // ----- Nachzeichnen -----
  function startTrace() {
    stop(); mode = 'trace'; tr = { i: 0, miss: 0 }; k = 0; paint();
    info.textContent = `Zeichne Strich 1 von ${n} mit dem Finger.`;
  }
  const toSvg = (e) => {
    const r = svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 109, ((e.clientY - r.top) / r.height) * 109];
  };
  let pts = null;
  svg.addEventListener('pointerdown', (e) => {
    if (mode !== 'trace' || !tr || tr.i >= n) return;
    svg.setPointerCapture(e.pointerId);
    pts = [toSvg(e)];
    user.setAttribute('d', `M${pts[0].join(',')}`);
    e.preventDefault();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!pts) return;
    pts.push(toSvg(e));
    user.setAttribute('d', 'M' + pts.map((p) => p.join(',')).join('L'));
  });
  const finish = () => {
    if (!pts) return;
    const drawn = pts; pts = null; user.setAttribute('d', '');
    if (mode !== 'trace' || drawn.length < 3 || dist(drawn[0], drawn[drawn.length - 1]) + drawn.length < 8) return;
    const ref = paths[tr.i];
    const L = ref.getTotalLength();
    const exp = Array.from({ length: 24 }, (_, j) => { const q = ref.getPointAtLength((L * j) / 23); return [q.x, q.y]; });
    const got = resample(drawn, 24);
    const ok = meanDist(got, exp) < TOL.shape && dist(got[0], exp[0]) < TOL.end && dist(got[23], exp[23]) < TOL.end;
    if (ok) return accept('');
    const back = meanDist(got.slice().reverse(), exp) < TOL.shape;
    tr.miss++;
    if (tr.miss >= 3) {
      info.textContent = 'Hier ist der Strich – weiter mit dem nächsten.';
      return accept('hint');
    }
    info.textContent = back ? 'Richtung stimmt nicht – der Strich läuft andersherum.' : 'Strich passt nicht ganz – versuche es noch einmal.';
    paths[tr.i].setAttribute('class', 'sp hint');
    setTimeout(() => { if (mode === 'trace' && tr && paths[tr.i]) paths[tr.i].setAttribute('class', 'sp ghost'); }, 900);
  };
  const accept = (flag) => {
    paths[tr.i].setAttribute('class', 'sp ' + (flag ? 'cur' : 'done'));
    tr.i++; tr.miss = 0; k = tr.i;
    if (tr.i >= n) { info.textContent = `Geschafft ✓ alle ${n} Striche.`; mode = 'view'; k = n; setTimeout(paint, 800); return; }
    if (!flag) info.textContent = `Richtig ✓ – Strich ${tr.i + 1} von ${n}.`;
  };
  svg.addEventListener('pointerup', finish);
  svg.addEventListener('pointercancel', () => { pts = null; user.setAttribute('d', ''); });

  paint(); stepInfo();
  box.append(svg, info,
    h('div', { class: 'row-btns' },
      h('button', { class: 'btn', 'aria-label': 'Voriger Strich', onclick: () => step(-1) }, '‹'),
      h('button', { class: 'btn primary', onclick: play }, '▶ Abspielen'),
      h('button', { class: 'btn', 'aria-label': 'Nächster Strich', onclick: () => step(1) }, '›'),
      h('button', { class: 'btn', onclick: startTrace }, '✎ Nachzeichnen')));
  return box;
}
