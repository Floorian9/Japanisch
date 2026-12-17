// Dialoge (#/dialog, #/dialog/<id>): Mission in 4 Schritten – Hören, Lesen (+ Satz → Karte), Shadowing, Rollenspiel (du sprichst B).
import { h, jp, prefs, showRomaji, toast } from '../ui.js';
import { loadAll } from '../content.js';
import { get } from '../db.js';
import { addCards } from '../plan.js';
import { speak, stop as stopTts } from '../tts.js';
import { canListen, micPanel, abortListen } from '../speech.js';
import { shadowLine } from './shadow.js';
import { lessons, lessonTimer, finishLesson } from '../lesson.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plain = (m) => m.replace(/\{([^|}]*)\|[^}]*\}/g, '$1');

async function all() {
  const out = [];
  for (const { items } of await loadAll(['dialog'])) out.push(...items);
  return out;
}

async function list(root) {
  const ds = await all();
  const done = await lessons();
  root.append(h('h2', {}, 'Dialoge'));
  if (!ds.length) { root.append(h('div', { class: 'card muted' }, 'Noch keine Dialog-Pakete vorhanden.')); return; }
  const next = ds.find((d) => !done[d.id]);
  if (next) root.append(h('a', { class: 'card step warn-card', href: '#/dialog/' + next.id },
    h('span', { class: 'grow' }, h('small', { class: 'muted' }, 'Nächste Mission'), h('b', {}, next.t)), h('span', { class: 'muted' }, '›')));
  root.append(h('div', { class: 'card steps' }, ds.map((d) =>
    h('a', { class: 'step', href: '#/dialog/' + d.id },
      h('span', { class: 'chk' + (done[d.id] ? ' on' : ''), 'aria-hidden': 'true' }, done[d.id] ? '✓' : ''),
      h('span', { class: 'grow' }, h('b', {}, d.t), h('small', { class: 'muted' }, `${d.s || ''} · ${d.l.length} Zeilen`)),
      h('span', { class: 'muted' }, '›')))));
}

async function mission(root, d) {
  const act = lessonTimer();
  const me = Object.keys(d.r || {}).find((k) => d.r[k] === 'du') || 'B';
  const rom = (reps = 0) => showRomaji(reps);
  const box = h('div', {});
  let cleanup = () => {};
  let run = 0;

  // ---- 1 Hören ----
  async function hear() {
    const lines = h('div', { class: 'card' }, d.l.map(([role, , ], i) =>
      h('div', { class: 'rv-exline', dataset: { i }, style: 'padding:6px 0' }, h('span', { class: 'badge' }, role), h('span', { class: 'grow muted' }, '…'))));
    const btn = h('button', { class: 'btn primary wide', onclick: play }, '▶ Dialog anhören');
    let playing = false;
    async function play() {
      act.tick();
      if (playing) { playing = false; run++; stopTts(); btn.textContent = '▶ Dialog anhören'; return; }
      playing = true; const my = ++run;
      btn.textContent = '⏹ Stopp';
      for (let i = 0; i < d.l.length && my === run; i++) {
        const row = lines.children[i];
        row.classList.add('playing'); row.style.background = 'var(--line)';
        await speak(d.l[i][1]);
        row.style.background = '';
        if (my === run) await sleep(500);
      }
      if (my === run) { playing = false; btn.textContent = '▶ Nochmal anhören'; }
    }
    cleanup = () => { run++; stopTts(); };
    box.replaceChildren(h('p', { class: 'muted' }, 'Erst nur zuhören – ohne Text. Worum geht es?'), lines, btn,
      h('p', { class: 'muted small center' }, 'Tipp: Mehrmals hören, dann „Lesen“.'));
  }

  // ---- 2 Lesen + Satz → Karte ----
  async function read() {
    const have = new Set();
    for (let i = 0; i < d.l.length; i++) if (await get('cards', `${d.id}.${i}:h`)) have.add(i);
    const cmp = new Map((d.c || []).map(([i, t]) => [i, t]));
    const rows = d.l.map(([role, text, de], i) => {
      const add = h('button', { class: 'btn icon sm', 'aria-label': 'Satz als Karte lernen', title: 'Als Karte lernen', onclick: async () => {
        act.tick();
        const n = await addCards([`${d.id}.${i}:h`, `${d.id}.${i}:s`]);
        add.textContent = '✓'; add.disabled = true;
        toast(n ? 'Karten angelegt (Hören + Sprechen)' : 'Karten waren schon vorhanden');
      } }, have.has(i) ? '✓' : '＋');
      add.disabled = have.has(i);
      return h('div', { class: 'card' },
        h('div', { class: 'rv-exline' },
          h('span', { class: 'badge' + (role === me ? ' new' : '') }, d.r?.[role] || role),
          h('span', {}, h('button', { class: 'btn icon sm', 'aria-label': 'Anhören', onclick: () => { act.tick(); speak(text); } }, '🔊'), add)),
        jp(text, { romaji: rom(), cls: 'jp' }),
        h('p', { class: 'muted small', style: 'margin:0' }, de),
        cmp.has(i) ? h('p', { class: 'small', style: 'margin:6px 0 0' }, '💬 ', cmp.get(i)) : null);
    });
    box.replaceChildren(
      d.k ? h('div', { class: 'card' }, h('b', {}, 'Kultur: '), d.k) : null,
      ...rows,
      d.n?.length ? h('div', { class: 'card' }, h('b', {}, 'Merke'), h('ul', {}, d.n.map((n) => h('li', {}, n)))) : null,
      d.u ? h('p', { class: 'muted small' }, '⚠ Inhalt unsicher – bitte gegenprüfen.') : null);
    cleanup = () => stopTts();
  }

  // ---- 3 Shadowing ----
  function shadow() {
    let i = 0, line = null;
    const holder = h('div', {});
    const pos = h('span', { class: 'muted' });
    const prev = h('button', { class: 'btn', onclick: () => go(-1) }, '‹ Zurück');
    const next = h('button', { class: 'btn primary', onclick: () => go(1) }, 'Weiter ›');
    const show = () => {
      line?.dispose();
      const [role, text, de] = d.l[i];
      line = shadowLine(text, { de, reps: 0, onAct: act.tick });
      pos.textContent = `Zeile ${i + 1} / ${d.l.length} · ${d.r?.[role] || role}`;
      prev.disabled = i === 0;
      next.disabled = i === d.l.length - 1;
      holder.replaceChildren(line.el);
    };
    const go = (n) => { act.tick(); i = Math.min(d.l.length - 1, Math.max(0, i + n)); show(); };
    show();
    cleanup = () => line?.dispose();
    box.replaceChildren(h('div', { class: 'rv-head' }, h('b', {}, 'Shadowing'), pos), holder, h('div', { class: 'row-btns' }, prev, next));
  }

  // ---- 4 Rollenspiel ----
  function play() {
    const my = ++run;
    let i = 0, mic = null;
    const stage = h('div', {});
    const log = h('div', {});
    const alive = () => my === run;

    async function next() {
      if (!alive()) return;
      act.tick();
      if (i >= d.l.length) return end();
      const [role, text, de] = d.l[i];
      if (role !== me) {
        const row = h('div', { class: 'card' }, h('span', { class: 'badge' }, d.r?.[role] || role), jp(text, { romaji: rom(), cls: 'jp' }), h('p', { class: 'muted small', style: 'margin:0' }, de));
        log.append(row);
        stage.replaceChildren(h('p', { class: 'muted center' }, '…'));
        i++;
        await speak(text);
        if (alive()) { await sleep(300); next(); }
        return;
      }
      i++;
      let shown = false;
      const reveal = () => {
        shown = true;
        target.replaceChildren(jp(text, { romaji: rom(), cls: 'jp big' }), h('p', { class: 'muted center' }, de));
        hint.disabled = true;
      };
      const target = h('div', { class: 'center' }, h('p', { class: 'de big' }, de), h('p', { class: 'muted small' }, 'Sag es auf Japanisch.'));
      const hint = h('button', { class: 'btn', onclick: () => { act.tick(); reveal(); } }, '👁 Text zeigen');
      const cont = h('button', { class: 'btn primary', onclick: () => { log.append(h('div', { class: 'card' }, h('span', { class: 'badge new' }, d.r?.[role] || 'du'), jp(text, { cls: 'jp' }), h('p', { class: 'muted small', style: 'margin:0' }, de))); next(); } }, 'Weiter ›');
      mic = canListen() && prefs.speech !== 'off' ? micPanel([text], { onResult: () => { act.tick(); if (!shown) reveal(); } }) : null;
      stage.replaceChildren(h('div', { class: 'card' }, h('span', { class: 'badge new' }, 'Du'), target,
        h('div', { class: 'row-btns' }, hint, h('button', { class: 'btn icon', 'aria-label': 'Vorbild anhören', onclick: () => { act.tick(); speak(text); } }, '🔊')),
        mic?.el, h('div', { class: 'row-btns' }, cont)));
    }
    async function end() {
      stage.replaceChildren(h('div', { class: 'card center' }, h('p', { class: 'score good' }, '✓ Mission geschafft'),
        h('p', { class: 'muted' }, 'Tipp: Wichtige Sätze unter „Lesen“ mit ＋ als Karten übernehmen.'),
        h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: play }, 'Nochmal'), h('a', { class: 'btn primary', href: '#/dialog' }, 'Zur Liste'))));
      await finishLesson(d.id, act);
    }
    cleanup = () => { run++; stopTts(); abortListen(); };
    box.replaceChildren(h('p', { class: 'muted' }, `Du sprichst Rolle ${me}. Die andere Rolle spricht die App.`), log, stage);
    next();
  }

  const TABS = [['Hören', hear], ['Lesen', read], ['Shadowing', shadow], ['Rollenspiel', play]];
  const tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([name, fn], k) =>
    h('button', { class: 'tab', role: 'tab', 'aria-selected': k === 0 ? 'true' : 'false', onclick: async (e) => {
      cleanup(); abortListen(); act.tick();
      tabs.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', t === e.currentTarget ? 'true' : 'false'));
      await fn();
    } }, name)));
  root.append(h('p', {}, h('a', { href: '#/dialog' }, '‹ Dialoge')), h('h2', {}, d.t), tabs, box);
  const onLeave = () => { window.removeEventListener('hashchange', onLeave); cleanup(); act.flush().catch(() => {}); };
  window.addEventListener('hashchange', onLeave);
  hear();
}

export async function render(root, args = []) {
  if (!args[0]) return list(root);
  const d = (await all()).find((x) => x.id === args[0]);
  if (!d) { root.append(h('div', { class: 'card' }, 'Dialog nicht gefunden. ', h('a', { href: '#/dialog' }, 'Zur Liste'))); return; }
  return mission(root, d);
}
