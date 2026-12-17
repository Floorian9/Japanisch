// Minimalpaare (#/minpairs): ein Wort hören → A oder B wählen. Optional nachsprechen. Kein SRS, Zeit zählt fürs Tagesziel.
// data/minpairs.json: [[A, B, deA, deB, Kategorie]]
import { h, jp, prefs, toast } from '../ui.js';
import { speak } from '../tts.js';
import { canListen, micPanel } from '../speech.js';
import { activity } from '../plan.js';
import { shuffle } from '../lesson.js';

const CAT = { lang: 'Lang/kurz', 'っ': 'Doppelkonsonant っ', 'ん': 'ん', 'ら': 'ら-Reihe (r) vs. d', 'ゃ': 'Klein ゃゅょ vs. groß やゆよ' };

export async function render(root) {
  let pairs = [];
  try { pairs = await (await fetch('data/minpairs.json')).json(); } catch {}
  if (!Array.isArray(pairs)) pairs = pairs.d || [];
  root.append(h('h2', {}, 'Minimalpaare'));
  if (!pairs.length) { root.append(h('div', { class: 'card muted' }, 'Noch keine Minimalpaare vorhanden (data/minpairs.json).')); return; }

  const act = activity('minpairs');
  const cats = [...new Set(pairs.map((p) => p[4]))];
  let cat = '', stats = { n: 0, ok: 0 }, cur = null, queue = [];
  const sel = h('select', { 'aria-label': 'Kategorie', class: 'opt', style: 'min-height:48px', onchange: () => { cat = sel.value; queue = []; next(); } },
    h('option', { value: '' }, 'Alle Kategorien'), cats.map((c) => h('option', { value: c }, CAT[c] || c)));
  const score = h('span', { class: 'muted' });
  const stage = h('div', {});

  const flush = () => act.flush().then((r) => { if (r) toast('🎉 Tagesziel erreicht!'); }).catch(() => {});
  const onLeave = () => { window.removeEventListener('hashchange', onLeave); flush(); };
  window.addEventListener('hashchange', onLeave);

  function next() {
    act.tick();
    if (!queue.length) queue = shuffle(pairs.filter((p) => !cat || p[4] === cat));
    const p = queue.pop();
    const side = Math.random() < 0.5 ? 0 : 1;
    cur = { p, side };
    score.textContent = `${stats.ok} / ${stats.n} richtig`;
    const word = p[side];
    const fb = h('div', {});
    const opts = [0, 1].map((k) => h('button', { class: 'opt', onclick: () => answer(k) },
      jp(p[k], { cls: 'jp' }), h('small', { class: 'muted', style: 'display:block' }, p[k + 2])));
    const again = h('button', { class: 'btn icon', 'aria-label': 'Nochmal hören', onclick: () => { act.tick(); speak(word); } }, '🔊');
    function answer(k) {
      act.tick();
      const ok = k === side;
      stats.n++; if (ok) stats.ok++;
      score.textContent = `${stats.ok} / ${stats.n} richtig`;
      opts.forEach((b, i) => { b.disabled = true; if (i === side) b.classList.add('ok'); });
      if (!ok) opts[k].classList.add('bad');
      const mic = canListen() && prefs.speech !== 'off' ? micPanel([word], { onResult: () => act.tick() }) : null;
      fb.replaceChildren(
        h('p', { class: 'center ' + (ok ? 'good' : 'warn') }, ok ? '✓ Richtig' : `✗ Gehört: ${word} (${p[side + 2]})`),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn', onclick: async () => { await speak(p[0]); await speak(p[1]); } }, '🔊 A, dann B'),
          h('button', { class: 'btn', onclick: () => speak(word, { rate: 0.75 }) }, '🐢 Langsam')),
        mic ? h('details', {}, h('summary', {}, 'Nachsprechen'), mic.el) : null,
        h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: () => { if (stats.n % 10 === 0) flush(); next(); } }, 'Weiter ›')));
    }
    stage.replaceChildren(h('div', { class: 'card center' },
      h('p', { class: 'muted' }, 'Welches Wort hörst du?'),
      h('div', { class: 'audio' }, again),
      h('div', { class: 'opts' }, opts), fb));
    speak(word);
  }

  root.append(h('div', { class: 'row' }, sel, score), stage);
  next();
}
