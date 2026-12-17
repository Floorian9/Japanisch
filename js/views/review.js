// Lernsitzung: #/review (Tagesplan), #/review/more (5 neue extra), #/review/leech (Problemkarten).
import { h, jp, prefs, showRomaji, toast } from '../ui.js';
import { session, rateCard, refreshCtx, today, goalFrac, goal, streak, dayEnd } from '../plan.js';
import { preview, fmtWait, NEW, LEARN, RELEARN, MIN } from '../srs.js';
import { item, splitId, allItems } from '../content.js';
import { speak, stop } from '../tts.js';
import { canListen, micPanel, suggest, abortListen } from '../speech.js';

const GRADES = [[1, 'Nochmal'], [2, 'Schwer'], [3, 'Gut'], [4, 'Leicht']];
const TYPE = { h: 'Hören', s: 'Sprechen', l: 'Lesen' };
const AHEAD = 20 * MIN;   // Lernkarten bis 20 Min vorziehen, wenn sonst nichts mehr da ist

let cur = null;
document.addEventListener('keydown', (e) => {
  if (!cur?.root.isConnected || !cur.onKey || e.target.closest?.('input,select,textarea')) return;
  cur.onKey(e);
});

const useMic = () => prefs.speech !== 'off' && canListen();
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export async function render(root, args = []) {
  const mode = ['leech', 'more'].includes(args[0]) ? args[0] : 'daily';
  const list = await session(mode);
  const s = { root, mode, main: list, pending: [], done: 0, ms: 0, onKey: null, busy: false,
    head: h('div', { class: 'rv-head' }), body: h('div', {}) };
  cur = s;
  root.replaceChildren(s.head, s.body);
  if (!list.length) return finish(s, true);
  next(s);
}

function pick(s) {
  const now = Date.now();
  s.pending.sort((a, b) => a.due - b.due);
  if (s.pending[0]?.due <= now) return s.pending.shift();
  if (s.main.length) return s.main.shift();
  if (s.pending[0] && s.pending[0].due - now < AHEAD) return s.pending.shift();
  return null;
}

function next(s) {
  stop();
  abortListen();
  const c = pick(s);
  if (!c) return finish(s);
  show(s, c);
}

function header(s, c, ty) {
  const left = s.main.length + s.pending.length + 1;
  const isNew = (c.st || NEW) === NEW;
  const tag = s.mode === 'leech' ? 'Problemkarte' : isNew ? 'Neu' : (c.st === LEARN || c.st === RELEARN) ? 'Lernen' : 'Wiederholung';
  s.head.replaceChildren(
    h('span', {}, h('b', {}, TYPE[ty] || ty), ' · ', h('span', { class: 'badge' + (isNew ? ' new' : '') }, tag)),
    h('span', { class: 'muted' }, `noch ${left}`));
}

// ---------- Bausteine ----------
const audioBtns = (text, auto) => {
  if (auto) setTimeout(() => speak(text), 150);
  return h('div', { class: 'audio' },
    h('button', { class: 'btn icon', 'aria-label': 'Anhören', onclick: () => speak(text) }, '🔊'),
    h('button', { class: 'btn icon', 'aria-label': 'Langsam anhören', onclick: () => speak(text, { rate: 0.75 }) }, '🐢'));
};
const unsure = (it) => it?.u ? h('p', { class: 'warn small' }, '⚠ Eintrag unsicher – bitte gegenprüfen.') : null;

function wordBack(it, rom) {
  return [
    h('div', { class: 'rv-main' }, jp(it.jp, { romaji: rom, cls: 'jp big' })),
    h('p', { class: 'de' }, it.de),
    it.ex ? h('div', { class: 'rv-ex' },
      h('div', { class: 'rv-exline' }, jp(it.ex, { romaji: rom }),
        h('button', { class: 'btn icon sm', 'aria-label': 'Beispiel anhören', onclick: () => speak(it.ex) }, '🔊')),
      h('p', { class: 'muted' }, it.exDe)) : null,
    it.ty === 'line' ? h('p', { class: 'muted small' }, `Dialog: ${it.dialog.t || it.dialog.id}`) : null,
    unsure(it),
  ];
}

function kanjiBack(it, rom) {
  return [
    h('div', { class: 'kj-grid' },
      h('span', { class: 'muted' }, 'On'), h('span', { lang: 'ja' }, it.on || '–'),
      h('span', { class: 'muted' }, 'Kun'), h('span', { lang: 'ja' }, it.kun || '–')),
    h('p', { class: 'de' }, it.de),
    it.merk ? h('p', { class: 'muted' }, '💡 ' + it.merk) : null,
    it.bsp ? h('div', { class: 'rv-ex' }, jp(it.bsp, { romaji: rom, cls: 'jp' })) : null,
    unsure(it),
  ];
}

function drillBack(it, rom) {
  return [
    jp(it.p, { romaji: rom, cls: 'jp' }),
    h('p', { class: 'muted' }, it.pDe),
    h('h3', {}, 'Mögliche Antworten'),
    ...(it.a || []).map((a) => h('div', { class: 'rv-exline' }, jp(a, { romaji: rom }),
      h('button', { class: 'btn icon sm', 'aria-label': 'Antwort anhören', onclick: () => speak(a) }, '🔊'))),
    unsure(it),
  ];
}

/** 4 Bedeutungen, Ablenker zuerst aus demselben Thema */
function options(it) {
  const pool = allItems().filter((x) => x.ty === 'vocab' && x.id !== it.id && x.de && x.de !== it.de);
  const same = shuffle(pool.filter((x) => x.t === it.t));
  const other = shuffle(pool.filter((x) => x.t !== it.t));
  const seen = new Set([it.de]);
  const out = [];
  for (const x of [...same, ...other]) {
    if (out.length >= 3) break;
    if (!seen.has(x.de)) { seen.add(x.de); out.push(x.de); }
  }
  return out.length ? shuffle([it.de, ...out]) : null;
}

// ---------- Karte ----------
function show(s, c) {
  const t0 = Date.now();
  const [cid, ty] = splitId(c.id);
  const it = item(cid);
  if (!it) return next(s);
  header(s, c, ty);
  const rom = showRomaji(c.reps || 0);
  const front = h('div', { class: 'rv-front' });
  const back = h('div', { class: 'rv-back', hidden: true });
  const act = h('div', { class: 'rv-act' });
  s.body.replaceChildren(h('div', { class: 'card rv-card' }, front, back), act);

  const grade = async (g) => {
    if (s.busy) return;
    s.busy = true;
    const ms = Math.min(Date.now() - t0, 60000);
    try {
      const { card: n, reached } = await rateCard(c, g, ms);
      s.done++; s.ms += ms;
      if ((n.st === LEARN || n.st === RELEARN) && n.due < dayEnd()) s.pending.push(n);
      if (reached) toast('🎉 Tagesziel erreicht!');
    } catch (e) { console.error(e); toast('Speichern fehlgeschlagen: ' + e.message); }
    s.busy = false;
    next(s);
  };

  const reveal = (suggest = 3, nodes) => {
    if (!back.hidden) return;
    back.replaceChildren(...(nodes || []).filter(Boolean));
    back.hidden = false;
    act.replaceChildren(gradeBar(c, suggest, grade));
    setTimeout(() => act.scrollIntoView({ block: 'end', behavior: 'smooth' }), 0);
    s.onKey = (e) => {
      if ('1234'.includes(e.key)) grade(+e.key);
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); grade(suggest); }
    };
  };
  const revealBtn = (label, fn) => {
    s.onKey = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); fn(); } };
    return h('button', { class: 'btn primary wide', onclick: fn }, label);
  };

  // Hören: Audio → Bedeutung
  if (ty === 'h') {
    const text = it.jp;
    front.append(audioBtns(text, true), h('p', { class: 'muted center' }, 'Was bedeutet das?'));
    const opts = it.ty === 'vocab' ? options(it) : null;
    let hinted = false;
    const showText = h('button', { class: 'btn ghost', onclick: () => {
      hinted = true; showText.replaceWith(h('div', { class: 'center' }, jp(text, { romaji: rom, cls: 'jp' })));
    } }, 'Schrift zeigen');
    const backNodes = () => wordBack(it, rom);
    if (opts) {
      const btns = opts.map((o) => h('button', { class: 'opt', onclick: () => choose(o) }, o));
      const choose = (o) => {
        const ok = o === it.de;
        btns.forEach((b) => { b.disabled = true; if (b.textContent === it.de) b.classList.add('ok'); else if (b.textContent === o) b.classList.add('bad'); });
        reveal(o == null || !ok ? 1 : hinted ? 2 : 3, backNodes());
        act.prepend(h('div', { class: 'opts done' }, btns));
      };
      act.append(h('div', { class: 'opts' }, btns),
        h('div', { class: 'row-btns' }, showText, h('button', { class: 'btn ghost', onclick: () => choose(null) }, 'Weiß nicht')));
      s.onKey = (e) => { const i = +e.key - 1; if (btns[i]) choose(opts[i]); };
    } else {
      act.append(h('div', { class: 'row-btns' }, showText), revealBtn('Aufdecken', () => reveal(hinted ? 2 : 3, backNodes())));
    }
    return;
  }

  // Sprechen: Deutsch bzw. gehörte Drill-Frage → Japanisch sagen. Die Erkennung schlägt die Bewertung vor
  // (nur der erste erkannte Versuch zählt; weitere Versuche nach dem Aufdecken sind Übung).
  if (ty === 's') {
    const drill = it.ty === 'drill';
    const targets = drill ? (it.a || []) : [it.jp];
    let hinted = false;
    if (drill) {
      const hint = h('button', { class: 'btn ghost', onclick: () => {
        hinted = true; hint.replaceWith(h('div', { class: 'center' }, jp(it.p, { romaji: rom, cls: 'jp' })));
      } }, 'Frage zeigen');
      front.append(audioBtns(it.p, true), h('p', { class: 'muted center' }, 'Antworte laut auf Japanisch.'), h('div', { class: 'center' }, hint));
    } else {
      front.append(h('p', { class: 'de big center' }, it.de), h('p', { class: 'muted center' }, 'Sag es laut auf Japanisch.'));
    }
    const open = (g, res) => {
      reveal(Math.min(g, hinted ? 2 : 4), drill ? drillBack(it, rom) : wordBack(it, rom));
      speak(res?.target || targets[0]);
    };
    if (useMic()) {
      let first = true;
      const mic = micPanel(targets, {
        onResult: (res) => { if (first) { first = false; open(suggest(res.score), res); } },
      });
      front.append(mic.el);
      act.append(h('div', { class: 'row-btns' }, h('button', { class: 'btn ghost', onclick: () => open(3) }, 'Ohne Mikro aufdecken')));
      s.onKey = (e) => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); mic.toggle(); }
        else if (e.key === 'a') open(3);
      };
    } else {
      act.append(revealBtn(drill ? 'Antworten zeigen' : 'Aufdecken', () => open(3)));
    }
    return;
  }

  // Lesen: Kanji → Bedeutung und Lesung
  if (ty === 'l') {
    front.append(h('div', { class: 'kanji-big', lang: 'ja' }, it.k), h('p', { class: 'muted center' }, 'Bedeutung und Lesung?'));
    act.append(revealBtn('Aufdecken', () => reveal(3, kanjiBack(it, rom))));
    return;
  }
  next(s);
}

function gradeBar(c, suggest, grade) {
  const now = Date.now();
  const p = preview(c, now, prefs.retention);
  return h('div', { class: 'grades' }, GRADES.map(([g, label]) =>
    h('button', { class: 'grade g' + g + (g === suggest ? ' sug' : ''), onclick: () => grade(g) },
      h('b', {}, label), h('small', {}, fmtWait(p[g].due - now)))));
}

// ---------- Ende ----------
async function finish(s, empty = false) {
  s.onKey = null;
  stop();
  await refreshCtx();
  const t = await today();
  const st = await streak();
  const gl = goal();
  const frac = goalFrac(t);
  const later = s.pending.sort((a, b) => a.due - b.due)[0];
  const min = Math.round(t.ms / 60000);
  s.head.replaceChildren();
  const again = (m) => () => render(s.root, [m]);
  let title, text;
  if (empty && s.mode === 'leech') { title = 'Keine Problemkarten 🎉'; text = 'Karten mit 4 oder mehr Fehlern landen hier.'; }
  else if (empty) { title = 'Nichts fällig'; text = 'Für heute ist alles erledigt – oder es gibt noch keine Inhalte.'; }
  else { title = later ? 'Pause' : 'Geschafft!'; text = `${s.done} Karten in ${Math.max(1, Math.round(s.ms / 60000))} Min.`; }
  s.body.replaceChildren(
    h('h2', {}, title),
    h('div', { class: 'card' },
      h('p', {}, text),
      later ? h('p', { class: 'muted' }, `Noch ${s.pending.length} Lernkarte(n) heute – wieder fällig in ${fmtWait(later.due - Date.now())}.`) : null,
      h('div', { class: 'goal' },
        h('div', { class: 'row' }, h('span', {}, 'Tagesziel'),
          h('b', {}, gl.type === 'min' ? `${min} / ${gl.n} Min` : `${t.count} / ${gl.n} Karten`)),
        h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': Math.round(frac * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 },
          h('i', { style: `width:${Math.round(frac * 100)}%` }))),
      h('p', { class: 'muted' }, st.cur ? `🔥 Streak: ${st.cur} Tag(e)` : 'Streak startet, sobald das Tagesziel erreicht ist.')),
    h('div', { class: 'row-btns' },
      later ? h('button', { class: 'btn primary', onclick: again(s.mode) }, 'Weiterlernen') : null,
      s.mode !== 'leech' ? h('button', { class: 'btn', onclick: again('more') }, '+5 neue Karten') : null,
      h('a', { class: 'btn', href: '#/home' }, 'Übersicht')),
  );
}
