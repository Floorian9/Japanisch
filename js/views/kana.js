// Kana-Kurs: Hiragana + Katakana. Lernen (Zeichen für Zeichen) → Quiz → Wiederholen (Leitner) + Einstufungstest.
// Zustand in kv "kana": {c:{zeichen:{b:Box 0–5, due:ts}}, t:{h:1,k:1}}; kv "kanaMastery" (0–1) steuert das Romaji.
// Beherrscht = Box ≥ 3. Neue Gruppe wird frei, wenn alle Zeichen der vorigen Box ≥ 1 haben.
import { h, ctx, toast } from '../ui.js';
import { kvGet, kvSet } from '../db.js';
import { hira2kata } from '../ja.js';
import { speak } from '../tts.js';
import { addTime } from '../plan.js';

const DAY = 864e5;
const GAP = [0, 1, 3, 7, 14, 30]; // Tage bis zur nächsten Wiederholung je Box
const MASTERED = 3;
let D, ST, tab = 'h';

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const box = (ch) => ST.c[ch]?.b ?? 0;

async function init() {
  if (!D) {
    const j = await (await fetch('data/kana.json')).json();
    D = { scripts: [], by: {}, groups: {} };
    for (const [sid, name] of [['h', 'Hiragana'], ['k', 'Katakana']]) {
      const groups = [], count = {};
      for (const g of j.g) {
        if (g.only && g.only !== sid) continue;
        const gid = `${sid}-${g.id}`;
        const c = g.c.map(([hi, ro, mh, mk]) => ({
          ch: sid === 'h' ? hi : hira2kata(hi), ro, hint: (sid === 'h' ? mh : mk) || '', sc: sid, gid, kind: g.k,
        }));
        c.forEach((x) => { count[x.ro] = (count[x.ro] || 0) + 1; });
        const grp = { id: gid, t: g.t, i: g.i, k: g.k, c, sc: sid };
        groups.push(grp);
        D.groups[gid] = grp;
      }
      // Zeichen mit gleichem Laut (じ/ぢ, ず/づ, お/を) → nur „Zeichen → Laut“ fragen
      groups.forEach((g) => g.c.forEach((x) => { x.amb = count[x.ro] > 1; D.by[x.ch] = x; }));
      D.scripts.push({ id: sid, t: name, groups });
    }
  }
  ST = await kvGet('kana', {});
  ST.c ??= {};
  ST.t ??= {};
}

// ---------- Zustand ----------
const unlocked = (g) => {
  const gs = D.scripts.find((s) => s.id === g.sc).groups;
  const i = gs.indexOf(g);
  return i === 0 || gs[i - 1].c.every((c) => box(c.ch) >= 1);
};
const unlockedChars = () => D.scripts.flatMap((s) => s.groups.filter(unlocked).flatMap((g) => g.c));
const dueChars = (now = Date.now()) => unlockedChars().filter((c) => ST.c[c.ch] && ST.c[c.ch].due <= now);
function mastery() {
  let n = 0, m = 0;
  for (const s of D.scripts) for (const g of s.groups) if (g.k !== 'x') for (const c of g.c) { n++; if (box(c.ch) >= MASTERED) m++; }
  return n ? m / n : 0;
}
async function save() {
  await kvSet('kana', ST);
  const v = mastery();
  await kvSet('kanaMastery', v);
  ctx.kana = v;
}
const scriptMastery = (s) => {
  const cs = s.groups.filter((g) => g.k !== 'x').flatMap((g) => g.c);
  return cs.filter((c) => box(c.ch) >= MASTERED).length / cs.length;
};

// ---------- Übersicht ----------
function overview(root) {
  const now = Date.now();
  const sc = D.scripts.find((s) => s.id === tab);
  const m = mastery(), pct = Math.round(m * 100);
  const due = dueChars(now).length;
  const started = Object.keys(ST.c).length;

  const cell = (c) => h('button', {
    class: 'kc b' + Math.min(box(c.ch), MASTERED), lang: 'ja', 'aria-label': `${c.ch} ${c.ro}, Stufe ${box(c.ch)}`,
    onclick: () => speak(c.ch),
  }, c.ch);

  root.append(h('div', {},
    h('div', { class: 'card' },
      h('div', { class: 'row' }, h('b', {}, 'Beherrschung'), h('span', {}, `${pct} %`)),
      h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Kana-Beherrschung' }, h('i', { style: `width:${pct}%` })),
      h('p', { class: 'muted small' }, pct < 80 ? 'Ab 80 % blendet die App das Romaji bei Wörtern automatisch aus.' : 'Das Romaji wird bei Wörtern automatisch ausgeblendet.'),
      started ? h('a', { class: 'btn primary wide', href: '#/kana/review' }, due ? `Wiederholen (${due} fällig)` : 'Üben (schwächste Zeichen)') : null),
    h('div', { class: 'tabs', role: 'tablist' }, D.scripts.map((s) =>
      h('button', {
        class: 'tab', role: 'tab', 'aria-selected': String(s.id === tab),
        onclick: () => { tab = s.id; root.replaceChildren(); overview(root); },
      }, `${s.t} · ${Math.round(scriptMastery(s) * 100)} %`))),
    tab === 'k' && scriptMastery(D.scripts[0]) < 0.5 ? h('p', { class: 'muted small' }, 'Empfehlung: erst Hiragana, dann Katakana.') : null,
    ST.t[tab] ? null : h('a', { class: 'card step', href: '#/kana/test/' + tab },
      h('span', { class: 'grow' }, h('b', {}, `${sc.t} schon gelernt?`), h('small', { class: 'muted' }, 'Einstufungstest, 24 Fragen: ab 90 % wird alles übersprungen')),
      h('span', { class: 'muted' }, '›')),
    ...sc.groups.map((g) => {
      const open = unlocked(g);
      const done = g.c.filter((c) => box(c.ch) >= MASTERED).length;
      return h('div', { class: 'card' + (open ? '' : ' locked') },
        h('div', { class: 'row' }, h('b', {}, (open ? '' : '🔒 ') + g.t), h('span', { class: 'muted small' }, `${done}/${g.c.length}`)),
        h('div', { class: 'kcs' }, g.c.map(cell)),
        open ? h('div', { class: 'row-btns' },
          h('a', { class: 'btn', href: `#/kana/learn/${g.id}` }, 'Lernen'),
          g.c.some((c) => ST.c[c.ch]) ? h('a', { class: 'btn', href: `#/kana/quiz/${g.id}` }, 'Quiz') : null)
          : h('p', { class: 'muted small' }, 'Wird frei, sobald die vorige Gruppe geübt ist.'));
    }),
    h('div', { class: 'legend small muted' },
      h('span', { class: 'kc b0 sm' }), ' neu  ', h('span', { class: 'kc b1 sm' }), ' geübt  ', h('span', { class: 'kc b3 sm' }), ' beherrscht'),
    h('details', { class: 'card' },
      h('summary', {}, 'Regeln: Langvokale, kleines っ, Partikel'),
      h('ul', { class: 'plain' },
        h('li', {}, 'Langvokale: Hiragana verdoppeln den Vokal (おかあさん = okāsan, おおきい = ōkii; oo und ou klingen als langes ō). Katakana verlängern mit ー (コーヒー = kōhī).'),
        h('li', {}, 'Kleines っ/ッ: Pause vor dem nächsten Konsonanten, der verdoppelt wird (きって = kitte, ざっし = zasshi).'),
        h('li', {}, 'Partikel: は = wa, へ = e, を = o. Innerhalb von Wörtern behalten は und へ ihren normalen Laut (ha, he).'),
        h('li', {}, 'Betonung: Japanisch hat Tonhöhenakzent, keine Druckbetonung. Alle Silben etwa gleich lang und gleich laut.'))),
  ));
}

// ---------- Lernen ----------
function learn(root, gid) {
  const g = D.groups[gid];
  if (!g || !unlocked(g)) { location.hash = '#/kana'; return; }
  const steps = [{ intro: true }, ...g.c];
  let i = 0;
  const draw = () => {
    const s = steps[i];
    root.replaceChildren(
      h('div', { class: 'rv-head' }, h('span', {}, g.t), h('span', { class: 'muted' }, `${i + 1} / ${steps.length}`)),
      h('div', { class: 'bar' }, h('i', { style: `width:${((i + 1) / steps.length) * 100}%` })),
      s.intro
        ? h('div', { class: 'card rv-card center' }, h('h2', {}, g.t), h('p', {}, g.i),
          h('div', { class: 'kcs center' }, g.c.map((c) => h('span', { class: 'kc', lang: 'ja' }, c.ch))))
        : h('div', { class: 'card rv-card center' },
          h('div', { class: 'kanji-big', lang: 'ja' }, s.ch),
          h('div', { class: 'de big' }, s.ro),
          s.hint ? h('p', { class: 'muted' }, s.hint) : null,
          h('div', { class: 'audio' }, h('button', { class: 'btn icon', 'aria-label': 'Anhören', onclick: () => speak(s.ch) }, '🔊'))),
      h('div', { class: 'row-btns' },
        i ? h('button', { class: 'btn', onclick: () => { i--; draw(); } }, 'Zurück') : null,
        h('button', { class: 'btn primary', onclick: () => { if (i < steps.length - 1) { i++; draw(); } else location.hash = '#/kana/quiz/' + gid; } },
          i < steps.length - 1 ? 'Weiter' : 'Zum Quiz')));
    if (!s.intro) speak(s.ch);
  };
  draw();
}

// ---------- Quiz ----------
const TYPES = { rk: 'Welcher Laut ist das?', ar: 'Welches Zeichen hörst du?', kr: 'Welches Zeichen ist das?' };

function makeQ(c, pool, type) {
  const others = pool.filter((x) => x.sc === c.sc && x.ro !== c.ro);
  const near = shuffle(others.filter((x) => x.gid === c.gid)).slice(0, 2);
  const ds = [], seen = new Set([c.ro]);
  for (const x of [...near, ...shuffle(others.filter((x) => !near.includes(x)))]) {
    if (seen.has(x.ro)) continue;
    seen.add(x.ro);
    ds.push(x);
    if (ds.length >= 3) break;
  }
  return { c, type, opts: shuffle([c, ...ds]) };
}

/** cfg: {title, chars, pool, passes, requeue, noAudio, onDone(res, firstOk) → {extra}|undefined, again, back} */
function runQuiz(root, cfg) {
  const queue = [], used = {};
  const typesFor = (c) => (c.amb ? ['rk'] : cfg.noAudio ? ['rk', 'kr'] : ['rk', 'ar', 'kr']);
  const nextType = (c, last) => {
    const t = typesFor(c), free = t.filter((x) => !(used[c.ch] || []).includes(x));
    const pickFrom = (free.length ? free : t).filter((x) => x !== last);
    const r = (pickFrom.length ? pickFrom : t)[Math.floor(Math.random() * (pickFrom.length || t.length))];
    (used[c.ch] ??= []).push(r);
    return r;
  };
  let last = null;
  for (let p = 0; p < (cfg.passes || 1); p++) {
    for (const c of shuffle([...cfg.chars])) { const t = nextType(c, last); last = t; queue.push({ c, type: t }); }
  }
  const res = {}; // zeichen → {ok, bad, first}
  const requeued = new Set();
  let answered = 0, ms = 0;

  const step = () => {
    if (!root.isConnected) return;
    if (!queue.length) return finish();
    const q = makeQ(queue[0].c, cfg.pool, queue[0].type);
    const c = q.c;
    const t0 = Date.now();
    const optEls = q.opts.map((o) => h('button', {
      class: 'opt' + (q.type === 'rk' ? '' : ' kana'), lang: q.type === 'rk' ? null : 'ja',
      onclick: (e) => answer(o, e.currentTarget),
    }, q.type === 'rk' ? o.ro : o.ch));
    const fb = h('div', { class: 'center', 'aria-live': 'polite' });
    const prompt = q.type === 'rk' ? h('div', { class: 'kanji-big', lang: 'ja' }, c.ch)
      : q.type === 'kr' ? h('div', { class: 'de big center' }, c.ro)
        : h('div', { class: 'audio' }, h('button', { class: 'btn icon', 'aria-label': 'Nochmal anhören', onclick: () => speak(c.ch) }, '🔊'));
    root.replaceChildren(
      h('div', { class: 'rv-head' }, h('span', {}, cfg.title), h('span', { class: 'muted' }, `${answered + 1} / ${answered + queue.length}`)),
      h('div', { class: 'bar' }, h('i', { style: `width:${(answered / (answered + queue.length)) * 100}%` })),
      h('div', { class: 'card rv-card center' }, prompt, h('p', { class: 'muted' }, TYPES[q.type])),
      h('div', { class: 'opts' }, optEls), fb);
    if (q.type === 'ar') speak(c.ch);

    function answer(o, el) {
      ms += Math.min(20000, Date.now() - t0);
      const ok = o === c;
      const r = (res[c.ch] ??= { ok: 0, bad: 0, first: ok });
      queue.shift();
      answered++;
      optEls.forEach((b) => { b.disabled = true; });
      el.classList.add(ok ? 'ok' : 'bad');
      if (ok) {
        r.ok++;
        if (cfg.noAudio) setTimeout(step, 350); else { speak(c.ch); setTimeout(step, 700); }
        return;
      }
      r.bad++;
      optEls[q.opts.indexOf(c)].classList.add('ok');
      if (cfg.requeue && !requeued.has(c.ch)) { requeued.add(c.ch); queue.push({ c, type: nextType(c, q.type) }); }
      fb.append(h('p', {}, h('span', { lang: 'ja', class: 'jp' }, c.ch), ' = ', h('b', {}, c.ro)),
        h('button', { class: 'btn primary', onclick: step }, 'Weiter'));
      if (!cfg.noAudio) speak(c.ch);
    }
  };

  async function finish() {
    const now = Date.now();
    const before = new Set(D.scripts.flatMap((s) => s.groups.filter(unlocked).map((g) => g.id)));
    const list = Object.entries(res);
    const firstOk = list.filter(([, r]) => r.first).length;
    const pass = cfg.pass ? firstOk / list.length >= cfg.pass : false;
    for (const [ch, r] of list) {
      const s = (ST.c[ch] ??= { b: 0, due: 0 });
      if (r.bad) {
        s.b = s.b >= MASTERED ? s.b - 2 : Math.max(0, s.b - 1);
        if (r.ok) s.b = Math.max(s.b, 1);
        s.due = now;
      } else if (s.b === 0 || s.due <= now) {
        s.b = Math.min(5, s.b + 1);
        s.due = now + GAP[s.b] * DAY;
      }
    }
    if (pass) {
      for (const g of D.scripts.find((s) => s.id === cfg.script).groups) {
        if (g.k === 'x') continue;
        for (const c of g.c) {
          const s = (ST.c[c.ch] ??= { b: 0, due: 0 });
          if (s.b < MASTERED) { s.b = MASTERED; s.due = now + GAP[MASTERED] * DAY; }
        }
      }
      ST.t[cfg.script] = 1;
    }
    await save();
    const fresh = D.scripts.flatMap((s) => s.groups.filter((g) => unlocked(g) && !before.has(g.id)));
    const wrong = list.filter(([, r]) => r.bad);
    const reached = await addTime(ms, 'kana');
    if (reached) toast('Tagesziel erreicht 🔥');
    root.replaceChildren(
      h('div', { class: 'card center' },
        h('h2', {}, cfg.title),
        h('p', { class: 'de big' }, `${firstOk} von ${list.length} auf Anhieb richtig`),
        cfg.pass ? h('p', {}, pass ? 'Bestanden: Das Schriftsystem gilt als bekannt, alle Gruppen sind freigeschaltet.' : `Für das Überspringen braucht es ${Math.round(cfg.pass * 100)} %. Du lernst ganz normal Gruppe für Gruppe.`) : null,
        wrong.length ? h('div', {}, h('p', { class: 'muted' }, 'Noch üben:'),
          h('div', { class: 'kcs center' }, wrong.map(([ch]) => h('span', { class: 'kc', lang: 'ja', title: D.by[ch].ro }, ch)))) : null,
        fresh.length ? h('p', { class: 'good' }, 'Neu freigeschaltet: ' + fresh.map((g) => g.t).join(', ')) : null),
      h('div', { class: 'row-btns' },
        cfg.again ? h('button', { class: 'btn', onclick: cfg.again }, 'Nochmal') : null,
        h('a', { class: 'btn primary', href: '#/kana' }, 'Zur Übersicht')));
  }
  step();
}

function startGroupQuiz(root, gid) {
  const g = D.groups[gid];
  if (!g || !unlocked(g)) { location.hash = '#/kana'; return; }
  const go = () => runQuiz(root, { title: g.t, chars: g.c, pool: unlockedChars(), passes: 2, requeue: true, again: async () => { await init(); go(); } });
  go();
}

function startReview(root) {
  const go = () => {
    const now = Date.now();
    let chars = shuffle(dueChars(now)).slice(0, 15);
    if (!chars.length) {
      chars = unlockedChars().filter((c) => ST.c[c.ch]).sort((a, b) => box(a.ch) - box(b.ch) || ST.c[a.ch].due - ST.c[b.ch].due).slice(0, 12);
    }
    if (!chars.length) { root.replaceChildren(h('div', { class: 'card muted' }, 'Lerne zuerst eine Gruppe.'), h('a', { class: 'btn', href: '#/kana' }, 'Zur Übersicht')); return; }
    runQuiz(root, { title: 'Wiederholen', chars, pool: unlockedChars(), requeue: true, again: async () => { await init(); go(); } });
  };
  go();
}

function startTest(root, sid) {
  const s = D.scripts.find((x) => x.id === sid);
  if (!s) { location.hash = '#/kana'; return; }
  const go = () => {
    const by = (k) => shuffle(s.groups.filter((g) => k.includes(g.k)).flatMap((g) => g.c));
    const chars = [...by(['v']).slice(0, 12), ...by(['d']).slice(0, 6), ...by(['c']).slice(0, 6)];
    runQuiz(root, {
      title: `Einstufungstest ${s.t}`, chars, pool: s.groups.filter((g) => g.k !== 'x').flatMap((g) => g.c),
      noAudio: true, pass: 0.9, script: sid, again: async () => { await init(); go(); },
    });
  };
  go();
}

export async function render(root, args = []) {
  await init();
  const [cmd, id] = args;
  if (cmd === 'learn') return learn(root, id);
  if (cmd === 'quiz') return startGroupQuiz(root, id);
  if (cmd === 'review') return startReview(root);
  if (cmd === 'test') return startTest(root, id);
  overview(root);
}
