// Diktat (#/diktat): Wort oder Satz hören → in Kana aufschreiben (PLAN.md §5).
// Eingabe: Kana-Kacheln antippen (Zielzeichen + verwechselbare Ablenker) oder tippen (Gboard Japanisch).
// Kein SRS; Zeit zählt fürs Tagesziel (activity 'diktat'). Einstellung kv "diktat" {m: 'w'|'s', typing}.
// Schreibweise: Furigana-Token → Lesung, Kana mit Ausspracheangabe ({は|わ}) → geschriebene Form; die Aussprache gilt auch.
import { h, jp, showRomaji, toast } from '../ui.js';
import { getAll, kvGet, kvSet } from '../db.js';
import { loadAll, item, splitId } from '../content.js';
import { activity } from '../plan.js';
import { speak, stop as stopTts } from '../tts.js';
import { parse, kata2hira, hira2kata, normalize } from '../ja.js';
import { NEW } from '../srs.js';
import { shuffle } from '../lesson.js';

const COUNT = 10;
const MAXLEN = { w: 8, s: 16 };
const KANA = /^[ぁ-ゖァ-ヺー]+$/;
const PUNCT = /[\s　.,!?;:'"()\[\]、。，．！？「」『』（）〜~…・]/g;
// Verwechselbar (Hiragana; bei Katakana-Zeichen umgewandelt). Gleich klingende Paare stehen in AMB und werden nie Ablenker.
const GROUPS = ['かが', 'きぎ', 'くぐ', 'けげ', 'こご', 'さざ', 'しじ', 'すず', 'せぜ', 'そぞ', 'ただ', 'てで', 'とど',
  'はばぱ', 'ひびぴ', 'ふぶぷ', 'へべぺ', 'ほぼぽ', 'つっ', 'やゃ', 'ゆゅ', 'よょ', 'あぁ', 'いぃ', 'うぅ', 'えぇ', 'おぉ',
  'ぬめ', 'われね', 'るろ', 'さち', 'はほ', 'いり', 'こに', 'おう', 'えい', 'んう'];
const KSHAPE = ['ソン', 'ツシ', 'クタ', 'ワウ', 'チテ', 'ヌス', 'コユ', 'ーイ'];
const AMB = ['おを', 'わは', 'えへ', 'じぢ', 'ずづ'];
const FILL = 'あいうえかきくけこさしすせそたちつてとなにぬねのひふほまみむめもやゆよらりるれろん';
const amb = (a, b) => AMB.some((p) => p.includes(a) && p.includes(b));
const isKata = (c) => /[ァ-ヺー]/.test(c);

const writeOf = (m) => parse(m).map((t) => (t.ruby ? t.r : t.b)).join('').replace(PUNCT, '');
const readOf = (m) => parse(m).map((t) => t.r).join('').replace(PUNCT, '');

/** Kacheln: Zielzeichen + Ablenker, gemischt */
function tiles(w) {
  const chars = [...w];
  const hs = new Set(chars.map(kata2hira));
  const ok = (d) => !hs.has(kata2hira(d)) && ![...hs].some((c) => amb(c, kata2hira(d)));
  const cand = new Set();
  for (const c of new Set(chars)) {
    const hc = kata2hira(c), k = isKata(c);
    for (const g of GROUPS) if (g.includes(hc)) for (const d of g) cand.add(k ? hira2kata(d) : d);
    if (k) for (const g of KSHAPE) if (g.includes(c)) for (const d of g) cand.add(d);
  }
  const n = Math.min(6, Math.max(3, Math.ceil(chars.length / 2)));
  const ds = shuffle([...cand].filter(ok)).slice(0, n);
  const kata = chars.filter(isKata).length > chars.length / 2;
  for (let i = 0; ds.length < n && i < 200; i++) {
    const d = FILL[Math.floor(Math.random() * FILL.length)];
    const dd = kata ? hira2kata(d) : d;
    if (ok(dd) && !ds.includes(dd)) ds.push(dd);
  }
  return shuffle([...chars, ...ds]);
}

/** Levenshtein-Ausrichtung → je Zeichen von a: true = passt */
function marks(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const out = new Array(a.length).fill(false);
  let i = a.length, j = b.length;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) { out[i - 1] = true; i--; j--; }
    else if (d[i][j] === d[i - 1][j - 1] + 1) { i--; j--; }
    else if (d[i][j] === d[i - 1][j] + 1) i--;
    else j--;
  }
  return { ok: out, dist: d[a.length][b.length] };
}

/** Übungsliste: gelernte :h-Karten zuerst, aufgefüllt aus den ersten Inhalten (index.json-Reihenfolge) */
async function pool(m) {
  const packs = await loadAll();
  const cards = await getAll('cards');
  const max = MAXLEN[m];
  const seen = new Set();
  const out = [];
  const fits = (it) => it && (m === 's'
    ? it.ty === 'line' || (it.ty === 'vocab' && it.t?.startsWith('satz'))
    : it.ty === 'vocab' && !it.t?.startsWith('satz'));
  const add = (it, reps = 0) => {
    if (out.length >= COUNT || !fits(it) || seen.has(it.jp)) return;
    const w = writeOf(it.jp);
    if (!w || w.length > max || !KANA.test(w)) return;
    seen.add(it.jp);
    out.push({ jp: it.jp, de: it.de, w, r: readOf(it.jp), reps });
  };
  for (const c of shuffle(cards.filter((c) => c.st && c.st !== NEW && c.id.endsWith(':h')))) add(item(splitId(c.id)[0]), c.reps);
  const learned = out.length;
  const rest = [];
  for (const { items } of packs) for (const it of items) if (rest.length < 40 && fits(it) && !seen.has(it.jp)) {
    const w = writeOf(it.jp);
    if (w && w.length <= max && KANA.test(w)) rest.push(it);
  }
  for (const it of shuffle(rest)) add(it);
  return { list: shuffle(out), learned };
}

export async function render(root) {
  const cfg = await kvGet('diktat', { m: 'w', typing: false });
  const act = activity('diktat');
  const flush = () => act.flush().then((r) => { if (r) toast('🎉 Tagesziel erreicht!'); }).catch(() => {});
  const onLeave = () => { window.removeEventListener('hashchange', onLeave); document.removeEventListener('visibilitychange', onVis); flush(); };
  const onVis = () => { if (document.hidden) flush(); };
  window.addEventListener('hashchange', onLeave);
  document.addEventListener('visibilitychange', onVis);

  const seg = (opts, cur, set) => h('div', { class: 'row-btns dk-seg' }, opts.map(([v, t]) =>
    h('button', { class: 'btn', 'aria-pressed': String(v === cur), onclick: () => set(v) }, t)));
  const modeBox = h('div', {});
  const head = h('div', { class: 'rv-head' }, h('b', {}, 'Diktat'), h('span', { class: 'muted' }));
  const stage = h('div', {});
  root.append(modeBox, head, stage);

  const drawModes = () => modeBox.replaceChildren(
    seg([['w', 'Wörter'], ['s', 'Sätze']], cfg.m, (v) => { cfg.m = v; kvSet('diktat', cfg); start(); }),
    seg([[false, '▦ Kacheln'], [true, '⌨ Tippen']], cfg.typing, (v) => { cfg.typing = v; kvSet('diktat', cfg); drawModes(); if (!done) show(); }));

  let list = [], i = 0, stats = { n: 0, ok: 0 }, done = false, info = '';

  async function start() {
    stopTts();
    drawModes();
    const p = await pool(cfg.m);
    list = p.list; i = 0; stats = { n: 0, ok: 0 }; done = false;
    info = p.learned < list.length ? `${p.learned} aus deinen Karten, ${list.length - p.learned} neu` : '';
    show();
  }

  function show() {
    if (!list.length) { stage.replaceChildren(h('div', { class: 'card muted' }, 'Keine passenden Inhalte gefunden.')); return; }
    if (i >= list.length) return summary();
    done = false;
    const x = list[i];
    head.lastChild.textContent = `${i + 1} / ${list.length} · ${stats.ok} richtig`;
    const picks = [];
    const ans = h('div', { class: 'dk-ans', lang: 'ja', 'aria-live': 'polite', 'aria-label': 'Deine Antwort' });
    const input = h('input', { type: 'text', lang: 'ja', class: 'dk-input', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      'aria-label': 'Antwort in Kana', placeholder: 'In Kana tippen (Gboard: Japanisch, Kana-Tastatur)',
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); check(false); } }, oninput: () => upd() });
    const checkBtn = h('button', { class: 'btn primary', onclick: () => check(false) }, 'Prüfen');
    const back = h('button', { class: 'btn', 'aria-label': 'Letztes Zeichen löschen', onclick: () => { act.tick(); const p = picks.pop(); if (p) p.btn.disabled = false; upd(); } }, '⌫');
    const drawAns = () => {
      ans.replaceChildren(...(picks.length ? picks.map((p) => h('span', {}, p.ch)) : [h('span', { class: 'ph' }, '…')]));
    };
    const upd = () => {
      if (!cfg.typing) drawAns();
      checkBtn.disabled = !(cfg.typing ? input.value.trim() : picks.length);
      back.disabled = !picks.length;
    };
    const tileBox = h('div', { class: 'dk-tiles' }, tiles(x.w).map((ch) => {
      const b = h('button', { class: 'opt dk-tile', lang: 'ja', onclick: () => { act.tick(); b.disabled = true; picks.push({ ch, btn: b }); upd(); } }, ch);
      return b;
    }));
    const fb = h('div', {});

    function check(give) {
      if (done) return;
      done = true;
      act.tick();
      stopTts();
      const raw = (cfg.typing ? input.value : picks.map((p) => p.ch).join('')).replace(PUNCT, '');
      const a = normalize(raw), tw = normalize(x.w), tr = normalize(x.r);
      const ok = !give && (a === tw || a === tr);
      stats.n++; if (ok) stats.ok++;
      head.lastChild.textContent = `${i + 1} / ${list.length} · ${stats.ok} richtig`;
      input.disabled = true; checkBtn.disabled = true; back.disabled = true;
      tileBox.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      const mw = marks([...a], [...tw]), mr = marks([...a], [...tr]);
      const mk = mr.dist < mw.dist ? mr : mw;
      const shown = [...raw].length === a.length ? [...raw] : [...a];
      const yours = a ? h('p', { class: 'center dk-yours', lang: 'ja' }, h('span', { class: 'muted small' }, 'Deine Antwort: '),
        shown.map((c, k) => h('span', { class: ok || mk.ok[k] ? '' : 'dk-bad' }, c))) : null;
      let note = null;
      if (ok && raw !== x.w) note = raw === x.r || a === tr && a !== tw ? `Geschrieben: ${x.w} (gesprochen ${x.r})` : `Schreibweise: ${x.w}`;
      fb.replaceChildren(...[
        h('p', { class: 'center ' + (ok ? 'good' : 'warn') }, ok ? '✓ Richtig' : give ? 'Lösung' : `✗ ${mk.dist} Abweichung${mk.dist === 1 ? '' : 'en'}`),
        yours,
        note ? h('p', { class: 'center small muted' }, note) : null,
        h('div', { class: 'card center' },
          x.jp.includes('{') ? h('div', { class: 'dk-sol', lang: 'ja' }, x.w) : null,
          jp(x.jp, { romaji: showRomaji(x.reps), cls: 'jp big' }),
          h('p', { class: 'muted' }, x.de),
          h('div', { class: 'audio' },
            h('button', { class: 'btn icon', 'aria-label': 'Anhören', onclick: () => { act.tick(); speak(x.jp); } }, '🔊'),
            h('button', { class: 'btn icon', 'aria-label': 'Langsam anhören', onclick: () => { act.tick(); speak(x.jp, { rate: 0.75 }); } }, '🐢'))),
        h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: () => { i++; if (stats.n % 5 === 0) flush(); show(); } },
          i === list.length - 1 ? 'Ergebnis ›' : 'Weiter ›'))].filter(Boolean));
      fb.querySelector('.btn.primary').focus();
    }

    stage.replaceChildren(h('div', { class: 'card center' },
      h('p', { class: 'muted' }, cfg.m === 's' ? 'Hör den Satz und schreib ihn in Kana.' : 'Hör das Wort und schreib es in Kana.'),
      h('div', { class: 'audio' },
        h('button', { class: 'btn icon', 'aria-label': 'Nochmal hören', onclick: () => { act.tick(); speak(x.jp); } }, '🔊'),
        h('button', { class: 'btn icon', 'aria-label': 'Langsam hören', onclick: () => { act.tick(); speak(x.jp, { rate: 0.75 }); } }, '🐢')),
      cfg.typing ? input : [ans, tileBox],
      h('div', { class: 'row-btns' }, cfg.typing ? null : back, checkBtn,
        h('button', { class: 'btn', onclick: () => check(true) }, 'Weiß nicht')),
      fb),
      i === 0 && info ? h('p', { class: 'muted small center' }, info) : '');
    upd();
    if (cfg.typing) input.focus();
    speak(x.jp);
  }

  function summary() {
    flush();
    head.lastChild.textContent = '';
    stage.replaceChildren(h('div', { class: 'card center' },
      h('p', { class: 'big-num' }, `${stats.ok} / ${stats.n}`),
      h('p', { class: 'muted' }, stats.ok === stats.n ? 'Alles richtig!' : 'richtig geschrieben'),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn primary', onclick: () => start() }, 'Neue Runde'),
        h('a', { class: 'btn', href: '#/home' }, 'Fertig'))));
  }

  await start();
}
