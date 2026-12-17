// Grammatik (#/grammar, #/grammar/<id>): Kurzerklärung, Beispiele mit Audio, Übungen (c = Lücke, o = Bausteine ordnen).
import { h, jp, showRomaji } from '../ui.js';
import { loadAll } from '../content.js';
import { speak } from '../tts.js';
import { lessons, lessonTimer, finishLesson, shuffle } from '../lesson.js';

async function all() {
  const out = [];
  for (const { items } of await loadAll(['grammar'])) out.push(...items);
  return out;
}

const audioBtn = (m, act) => h('button', { class: 'btn icon sm', 'aria-label': 'Anhören', onclick: () => { act?.tick(); speak(m); } }, '🔊');

async function list(root) {
  const gs = await all();
  const done = await lessons();
  if (!gs.length) { root.append(h('h2', {}, 'Grammatik'), h('div', { class: 'card muted' }, 'Noch keine Grammatik-Pakete vorhanden.')); return; }
  const next = gs.find((g) => !done[g.id]);
  root.append(h('h2', {}, 'Grammatik'));
  if (next) root.append(h('a', { class: 'card step warn-card', href: '#/grammar/' + next.id },
    h('span', { class: 'grow' }, h('small', { class: 'muted' }, 'Nächste Mini-Lektion'), h('b', {}, jp(next.t, { cls: 'jp sm' }))),
    h('span', { class: 'muted' }, '›')));
  const lvs = [...new Set(gs.map((g) => g.lv))].sort((a, b) => b - a);
  for (const lv of lvs) {
    root.append(h('h3', {}, 'N' + lv),
      h('div', { class: 'card steps' }, gs.filter((g) => g.lv === lv).map((g) =>
        h('a', { class: 'step', href: '#/grammar/' + g.id },
          h('span', { class: 'chk' + (done[g.id] ? ' on' : ''), 'aria-hidden': 'true' }, done[g.id] ? '✓' : ''),
          h('span', { class: 'grow' }, h('b', { lang: 'ja' }, g.t), h('small', { class: 'muted' }, (g.e || '').slice(0, 60))),
          h('span', { class: 'muted' }, '›')))));
  }
}

/** Lückentext: q = ["c", Satz mit ＿, Optionen, Index der Lösung] */
function cloze(q, done) {
  const [, sentence, opts, ans] = q;
  const sent = h('div', { class: 'center' });
  const show = (fill) => sent.replaceChildren(jp(fill == null ? sentence : sentence.replace('＿', fill), { cls: 'jp big' }));
  show(null);
  const order = shuffle(opts.map((o, i) => i));
  const box = h('div', { class: 'opts' });
  const fb = h('p', { class: 'center', 'aria-live': 'polite' });
  const btns = order.map((i) => h('button', { class: 'opt', lang: 'ja', onclick: () => {
    const ok = i === ans;
    btns.forEach((b, k) => { b.disabled = true; if (order[k] === ans) b.classList.add('ok'); });
    if (!ok) btns[order.indexOf(i)].classList.add('bad');
    show(opts[ans]);
    fb.textContent = ok ? '✓ Richtig' : '✗ Richtig ist: ' + opts[ans].replace(/\{([^|}]*)\|[^}]*\}/g, '$1');
    fb.className = 'center ' + (ok ? 'good' : 'warn');
    speak(sentence.replace('＿', opts[ans]));
    done(ok);
  } }, jp(opts[i], { cls: 'jp' })));
  box.append(...btns);
  return h('div', {}, h('p', { class: 'muted center' }, 'Welches Wort passt in die Lücke?'), sent, box, fb);
}

/** Bausteine ordnen: q = ["o", [Bausteine in richtiger Reihenfolge], Deutsch] */
function order(q, done) {
  const [, parts, de] = q;
  const chips = shuffle(parts.map((p, i) => ({ p, i })));
  const picked = [];
  const line = h('div', { class: 'kcs center', style: 'min-height:56px' });
  const pool = h('div', { class: 'kcs center' });
  const fb = h('p', { class: 'center', 'aria-live': 'polite' });
  let locked = false;
  const chipBtn = (c, inAnswer) => h('button', { class: 'kc', lang: 'ja', style: 'min-width:56px;height:52px;font-size:1.2rem', onclick: () => {
    if (locked) return;
    if (inAnswer) picked.splice(picked.indexOf(c), 1); else picked.push(c);
    draw();
  } }, jp(c.p, { cls: 'jp' }));
  const check = h('button', { class: 'btn primary', disabled: true, onclick: () => {
    locked = true;
    const ok = picked.every((c, k) => c.p === parts[k]);
    fb.textContent = ok ? '✓ Richtig' : '✗ Richtig: ' + parts.join(' ').replace(/\{([^|}]*)\|[^}]*\}/g, '$1');
    fb.className = 'center ' + (ok ? 'good' : 'warn');
    check.disabled = true;
    speak(parts.join(''));
    done(ok);
  } }, 'Prüfen');
  function draw() {
    line.replaceChildren(...picked.map((c) => chipBtn(c, true)));
    pool.replaceChildren(...chips.filter((c) => !picked.includes(c)).map((c) => chipBtn(c, false)));
    check.disabled = locked || picked.length !== parts.length;
  }
  draw();
  return h('div', {}, h('p', { class: 'muted center' }, 'Bringe die Bausteine in die richtige Reihenfolge:'),
    h('p', { class: 'de center' }, de), line, h('hr', {}), pool, h('div', { class: 'row-btns' }, check), fb);
}

async function lesson(root, g) {
  const act = lessonTimer();
  const rom = showRomaji(0);
  const qs = g.q || [];
  const stage = h('div', {});
  root.append(
    h('p', {}, h('a', { href: '#/grammar' }, '‹ Grammatik')),
    h('h2', { lang: 'ja' }, g.t),
    h('div', { class: 'card' }, h('p', {}, g.e || ''), g.u ? h('p', { class: 'muted small' }, '⚠ Inhalt unsicher – bitte gegenprüfen.') : null),
    h('h3', {}, 'Beispiele'),
    h('div', { class: 'card' }, (g.x || []).map(([jpText, de]) =>
      h('div', { class: 'rv-exline' }, h('div', {}, jp(jpText, { romaji: rom }), h('small', { class: 'muted' }, de)), audioBtn(jpText, act)))),
    h('h3', {}, 'Übung'),
    stage);

  let i = 0, right = 0;
  const step = () => {
    act.tick();
    if (i >= qs.length) return summary();
    const q = qs[i];
    const next = h('button', { class: 'btn primary', hidden: true, onclick: () => { i++; step(); } }, i === qs.length - 1 ? 'Fertig' : 'Weiter ›');
    const onDone = (ok) => { act.tick(); if (ok) right++; next.hidden = false; next.focus(); };
    stage.replaceChildren(h('div', { class: 'card' },
      h('div', { class: 'rv-head' }, h('b', {}, 'Aufgabe'), h('span', { class: 'muted' }, `${i + 1} / ${qs.length}`)),
      q[0] === 'o' ? order(q, onDone) : cloze(q, onDone),
      h('div', { class: 'row-btns' }, next)));
  };
  const summary = async () => {
    const frac = qs.length ? right / qs.length : 1;
    stage.replaceChildren(h('div', { class: 'card center' },
      h('p', { class: 'score ' + (frac >= 0.8 ? 'good' : 'warn') }, `${right} / ${qs.length} richtig`),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn', onclick: () => { i = 0; right = 0; step(); } }, 'Nochmal'),
        h('a', { class: 'btn primary', href: '#/grammar' }, 'Zur Liste'))));
    await finishLesson(g.id, act, { best: frac });
  };
  const onLeave = () => { window.removeEventListener('hashchange', onLeave); act.flush().catch(() => {}); };
  window.addEventListener('hashchange', onLeave);
  if (qs.length) step(); else { stage.replaceChildren(h('div', { class: 'card' }, h('button', { class: 'btn primary', onclick: summary }, 'Lektion abschließen'))); }
}

export async function render(root, args = []) {
  if (!args[0]) return list(root);
  const g = (await all()).find((x) => x.id === args[0]);
  if (!g) { root.append(h('div', { class: 'card' }, 'Lektion nicht gefunden. ', h('a', { href: '#/grammar' }, 'Zur Liste'))); return; }
  return lesson(root, g);
}
