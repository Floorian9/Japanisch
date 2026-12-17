// Shadowing (#/shadow): Satz abspielen und gleichzeitig mitsprechen (Aufnahme), danach Vorlage und eigene Aufnahme
// direkt nacheinander. Sätze: aus gelernten Karten (Survival-Sätze, Beispielsätze, Dialogzeilen), aufgefüllt mit
// den ersten Survival-Sätzen. Ab 2 Min am Tag → Tagesflag "shadow". Aufnahmen bleiben nur im Speicher.
// shadowLine() ist der Baustein für die Dialog-Missionen (Block 6).
import { h, jp, prefs, showRomaji, toast } from '../ui.js';
import { getAll } from '../db.js';
import { loadAll, item, splitId } from '../content.js';
import { activity, today, flags, setFlag } from '../plan.js';
import { speak, stop as stopTts } from '../tts.js';
import { canRecord, canListen, record, playBlob, stopPlayback, micPanel, abortListen } from '../speech.js';
import { NEW } from '../srs.js';

const GOAL = 2 * 60000;
const COUNT = 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Ein Satz zum Shadowing. → {el, dispose()} */
export function shadowLine(markup, { de = '', reps = 0, onAct = () => {} } = {}) {
  let take = null, rec = null, seq = 0, disposed = false;
  const slowBox = h('input', { type: 'checkbox', class: 'switch sm', 'aria-label': 'Langsam' });
  const rate = () => (slowBox.checked ? 0.75 : 1);
  const status = h('p', { class: 'muted small center', 'aria-live': 'polite' },
    canRecord() ? 'Tippe ⏺: Der Satz läuft und du sprichst gleichzeitig mit. Kopfhörer helfen.' : 'Aufnahme nicht möglich – sprich einfach mit.');
  const recBtn = h('button', { class: 'btn primary', onclick: () => shadow() }, '⏺ Mitsprechen');
  const cmpBtn = h('button', { class: 'btn', disabled: true, onclick: () => compare() }, '▶ Vorlage + ich');
  const meBtn = h('button', { class: 'btn', disabled: true, onclick: () => { onAct(); seq++; playBlob(take); } }, '▶ Nur ich');
  const mic = canListen() && prefs.speech !== 'off' ? micPanel([markup], { onResult: () => onAct() }) : null;

  async function shadow() {
    onAct();
    if (rec) return stopTake();
    const my = ++seq;
    stopPlayback();
    if (!canRecord()) { await speak(markup, { rate: rate() }); return; }
    abortListen();
    try { rec = await record(); } catch (e) { status.textContent = 'Mikrofon: ' + (e.name === 'NotAllowedError' ? 'nicht erlaubt' : e.message); return; }
    if (disposed) { rec.stop(); rec = null; return; }
    recBtn.textContent = '⏹ Stopp';
    recBtn.classList.add('rec');
    status.textContent = 'Aufnahme läuft – sprich mit!';
    await sleep(200);
    if (my === seq && rec) await speak(markup, { rate: rate() });
    if (my === seq && rec) await sleep(1000);   // Nachlauf, falls du etwas später fertig bist
    if (my === seq && rec) stopTake();
  }
  async function stopTake() {
    const r = rec;
    rec = null;
    seq++;
    stopTts();
    recBtn.textContent = '⏺ Nochmal';
    recBtn.classList.remove('rec');
    take = await r.stop();
    if (disposed) return;
    cmpBtn.disabled = meBtn.disabled = false;
    status.textContent = 'Jetzt vergleichen: Vorlage und deine Aufnahme direkt nacheinander.';
    onAct();
  }
  async function compare() {
    if (!take) return;
    onAct();
    const my = ++seq;
    await speak(markup, { rate: rate() });
    if (my !== seq) return;
    await sleep(300);
    if (my === seq) await playBlob(take);
    onAct();
  }

  const el = h('div', { class: 'card sh-card' },
    h('div', { class: 'sh-text' }, jp(markup, { romaji: showRomaji(reps), cls: 'jp big' })),
    de ? h('p', { class: 'muted center' }, de) : null,
    h('div', { class: 'audio' },
      h('button', { class: 'btn icon', 'aria-label': 'Anhören', onclick: () => { onAct(); speak(markup); } }, '🔊'),
      h('button', { class: 'btn icon', 'aria-label': 'Langsam anhören', onclick: () => { onAct(); speak(markup, { rate: 0.75 }); } }, '🐢')),
    h('div', { class: 'row-btns' }, recBtn),
    h('div', { class: 'row-btns' }, cmpBtn, meBtn),
    h('label', { class: 'row-btns small muted sh-slow' }, slowBox, 'Vorlage langsam (0,75×)'),
    status,
    mic ? h('details', { class: 'sh-check' }, h('summary', {}, 'Aussprache prüfen (Spracherkennung)'), mic.el) : null);

  return {
    el,
    dispose() {
      disposed = true;
      seq++;
      if (rec) { rec.stop(); rec = null; }
      take = null;
      stopTts(); stopPlayback(); abortListen();
    },
  };
}

/** Sätze für die Übung */
async function pool() {
  const packs = await loadAll();
  const cards = await getAll('cards');
  const seen = new Set();
  const out = [];
  const add = (jp, de, reps = 0) => { if (jp && !seen.has(jp) && out.length < COUNT) { seen.add(jp); out.push({ jp, de, reps }); } };
  for (const c of shuffle(cards.filter((c) => c.st && c.st !== NEW && c.id.endsWith(':h')))) {
    const it = item(splitId(c.id)[0]);
    if (!it) continue;
    if (it.ty === 'line' || (it.ty === 'vocab' && it.t?.startsWith('satz'))) add(it.jp, it.de, c.reps);
    else if (it.ty === 'vocab' && it.ex) add(it.ex, it.exDe, c.reps);
  }
  for (const { items } of packs) for (const it of items) if (it.ty === 'vocab' && it.t?.startsWith('satz')) add(it.jp, it.de);
  return out;
}

const fmt = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export async function render(root) {
  const list = await pool();
  if (!list.length) {
    root.append(h('h2', {}, 'Shadowing'), h('div', { class: 'card muted' }, 'Noch keine Sätze vorhanden.'));
    return;
  }
  const act = activity('shadow');
  let base = (await today()).kinds.shadow || 0;
  let flagged = !!(await flags()).shadow;
  let i = 0, line = null, saving = null, left = false;

  const fill = h('i', {});
  const time = h('b', {});
  const pos = h('span', { class: 'muted' });
  const box = h('div', {});
  const prev = h('button', { class: 'btn', onclick: () => go(-1) }, '‹ Zurück');
  const nextBtn = h('button', { class: 'btn primary', onclick: () => go(1) }, 'Weiter ›');

  const save = () => (saving ??= (async () => {
    try {
      const reached = await act.flush();
      base = (await today()).kinds.shadow || 0;
      if (!flagged && base >= GOAL) { flagged = true; await setFlag('shadow'); if (!left) toast('✓ Shadowing für heute erledigt'); }
      if (reached) toast('🎉 Tagesziel erreicht!');
    } catch (e) { console.error(e); }
    saving = null;
  })());

  const upd = () => {
    const ms = base + act.ms;
    fill.style.width = Math.min(100, (ms / GOAL) * 100) + '%';
    time.textContent = `${fmt(Math.min(ms, GOAL))} / ${fmt(GOAL)}` + (ms >= GOAL ? ' ✓' : '');
    if (!flagged && ms >= GOAL) save();
  };
  const timer = setInterval(upd, 1000);

  const show = () => {
    line?.dispose();
    const x = list[i];
    line = shadowLine(x.jp, { de: x.de, reps: x.reps, onAct: act.tick });
    pos.textContent = `Satz ${i + 1} / ${list.length}`;
    prev.disabled = i === 0;
    nextBtn.textContent = i === list.length - 1 ? 'Fertig' : 'Weiter ›';
    box.replaceChildren(line.el);
  };
  const go = (d) => {
    act.tick();
    if (i + d >= list.length) { save(); location.hash = '#/home'; return; }
    i = Math.max(0, i + d);
    show();
  };

  const onVis = () => { if (document.hidden) save(); };
  const onLeave = () => {
    left = true;
    clearInterval(timer);
    line?.dispose();
    save();
    window.removeEventListener('hashchange', onLeave);
    document.removeEventListener('visibilitychange', onVis);
  };
  window.addEventListener('hashchange', onLeave);
  document.addEventListener('visibilitychange', onVis);

  root.append(
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', {}, 'Heute'), time),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Shadowing heute' }, fill),
      h('p', { class: 'muted small' }, 'Hören und gleichzeitig nachsprechen – Rhythmus und Melodie zählen mehr als Perfektion.')),
    h('div', { class: 'rv-head' }, h('b', {}, 'Shadowing'), pos),
    box,
    h('div', { class: 'row-btns' }, prev, nextBtn));
  upd();
  show();
}
