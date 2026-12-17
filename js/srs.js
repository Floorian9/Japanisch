// FSRS-6 (Standardparameter), eigene kleine Implementierung.
// Karte: {id, due, s, d, st, step, reps, laps, last, leech, ivl}
//   st: 0 neu, 1 lernend, 2 Wiederholung, 3 neu lernend (nach Fehler)
//   s = Stabilität (Tage), d = Schwierigkeit (1–10), laps = vergessen in Wiederholung
// Bewertung g: 1 Nochmal, 2 Schwer, 3 Gut, 4 Leicht

const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
export const MIN = 60000, DAY = 86400000;
export const NEW = 0, LEARN = 1, REVIEW = 2, RELEARN = 3;
const LEARN_STEPS = [1, 10];   // Minuten
const RELEARN_STEPS = [10];
const MAX_IVL = 36500;
export const LEECH_LAPS = 4;

const DECAY = -W[20];
const FACTOR = 0.9 ** (1 / DECAY) - 1;
const clampD = (d) => Math.min(10, Math.max(1, d));
const clampS = (s) => Math.max(0.001, s);
const d0 = (g) => W[4] - Math.exp(W[5] * (g - 1)) + 1;

/** Abrufwahrscheinlichkeit nach t Tagen bei Stabilität s */
export const retrievability = (t, s) => (1 + FACTOR * t / s) ** DECAY;
/** Intervall (Tage) für Zielretention ret */
export const interval = (s, ret) => s / FACTOR * (ret ** (1 / DECAY) - 1);

const nextD = (d, g) => clampD(W[7] * d0(4) + (1 - W[7]) * (d - W[6] * (g - 3) * (10 - d) / 9));
const recallS = (d, s, r, g) => s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1)
  * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
const forgetS = (d, s, r) => Math.min(
  W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]),
  s / Math.exp(W[17] * W[18]));
const shortS = (s, g) => {
  let inc = Math.exp(W[17] * (g - 3 + W[18])) * s ** -W[19];
  if (g >= 3) inc = Math.max(inc, 1);
  return s * inc;
};

// Deterministischer Zufall (gleiches Ergebnis in Vorschau und Bewertung)
function rand(str) {
  let x = 2166136261;
  for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619);
  return ((x >>> 0) % 100000) / 100000;
}
function fuzz(ivl, seed) {
  if (ivl < 2.5) return Math.round(ivl);
  let delta = 1;
  for (const [a, b, f] of [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]]) delta += f * Math.max(0, Math.min(ivl, b) - a);
  const lo = Math.max(2, Math.round(ivl - delta)), hi = Math.round(ivl + delta);
  return Math.min(MAX_IVL, Math.floor(rand(seed) * (hi - lo + 1)) + lo);
}

function step(c, g, now) {
  const n = { ...c, reps: (c.reps || 0) + 1, last: now, laps: c.laps || 0 };
  const st = c.st || NEW;
  if (st === NEW) { n.s = clampS(W[g - 1]); n.d = clampD(d0(g)); }
  else {
    const t = Math.max(0, (now - (c.last || now)) / DAY);
    n.d = nextD(c.d, g);
    if (t < 1) n.s = shortS(c.s, g);
    else n.s = g === 1 ? forgetS(c.d, c.s, retrievability(t, c.s)) : recallS(c.d, c.s, retrievability(t, c.s), g);
    n.s = clampS(n.s);
  }
  let mins = null;
  if (st === REVIEW) {
    if (g === 1) { n.laps++; n.st = RELEARN; n.step = 0; mins = RELEARN_STEPS[0]; }
  } else {
    const steps = st === RELEARN ? RELEARN_STEPS : LEARN_STEPS;
    const cur = st === NEW ? 0 : (c.step || 0);
    n.st = st === RELEARN ? RELEARN : LEARN;
    if (g === 1) { n.step = 0; mins = steps[0]; }
    else if (g === 2) { n.step = cur; mins = cur === 0 ? (steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[0] * 1.5) : steps[cur]; }
    else if (g === 3 && cur + 1 < steps.length) { n.step = cur + 1; mins = steps[cur + 1]; }
  }
  if (mins != null) { n.due = now + mins * MIN; n.ivl = 0; }
  else { n.st = REVIEW; n.step = 0; n.ivl = null; }
  return n;
}

/** Ergebnis aller vier Bewertungen: {1:karte, 2:…, 3:…, 4:…} */
export function preview(card, now = Date.now(), ret = 0.9) {
  const out = {};
  for (const g of [1, 2, 3, 4]) out[g] = step(card, g, now);
  const days = [];
  for (const g of [1, 2, 3, 4]) {
    if (out[g].ivl !== null) continue;
    out[g].ivl = Math.min(MAX_IVL, Math.max(1, fuzz(interval(out[g].s, ret), `${card.id}:${out[g].reps}:${g}`)));
    days.push(g);
  }
  // Tagesintervalle: Schwer ≤ Gut < Leicht (0 = Lernschritt in Minuten)
  if (out[2].ivl && out[3].ivl) {
    out[2].ivl = Math.min(out[2].ivl, out[3].ivl);
    out[3].ivl = Math.max(out[3].ivl, out[2].ivl + 1);
  }
  if (out[3].ivl && out[4].ivl) out[4].ivl = Math.max(out[4].ivl, out[3].ivl + 1);
  for (const g of days) { out[g].ivl = Math.min(MAX_IVL, out[g].ivl); out[g].due = now + out[g].ivl * DAY; }
  for (const g of [1, 2, 3, 4]) out[g].leech = out[g].laps >= LEECH_LAPS && out[g].s < 21 ? 1 : 0;
  return out;
}

export const rate = (card, g, now = Date.now(), ret = 0.9) => preview(card, now, ret)[g];

/** Kurzlabel für die Wartezeit: „1 Min“, „3 Std“, „4 T“, „2,5 Mon“, „1,2 J“ */
export function fmtWait(ms) {
  const m = ms / MIN;
  if (m < 60) return Math.max(1, Math.round(m)) + ' Min';
  if (m < 1440) return Math.round(m / 60) + ' Std';
  const d = Math.round(ms / DAY);
  if (d < 30) return d + ' T';
  if (d < 365) return (d / 30).toFixed(1).replace('.', ',').replace(',0', '') + ' Mon';
  return (d / 365).toFixed(1).replace('.', ',').replace(',0', '') + ' J';
}
