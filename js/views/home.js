// Startseite: Tagesplan, Tagesziel, Streak.
import { h } from '../ui.js';
import { dailyPlan } from '../plan.js';
import { CONFIG } from '../../config.js';

const TILES = [
  ['kana', 'Kana-Kurs', 'Hiragana & Katakana'],
  ['vocab', 'Wörter', 'Wortschatz nach Thema'],
  ['kanji', 'Kanji', 'Lesen & Strichfolge'],
  ['grammar', 'Grammatik', 'Mini-Lektionen'],
  ['dialog', 'Dialoge', 'Missionen & Shadowing'],
  ['minpairs', 'Minimalpaare', 'Ähnliche Laute hören'],
  ['diktat', 'Diktat', 'Hören & in Kana schreiben'],
  ['stats', 'Statistik', 'Streak & Fortschritt'],
];

const step = (done, title, sub, href) => {
  const inner = [h('span', { class: 'chk' + (done ? ' on' : ''), 'aria-hidden': 'true' }, done ? '✓' : ''),
    h('span', { class: 'grow' }, h('b', {}, title), h('small', { class: 'muted' }, sub))];
  return href ? h('a', { class: 'step', href, 'aria-label': `${title}: ${sub}${done ? ', erledigt' : ''}` }, ...inner, h('span', { class: 'muted' }, '›'))
    : h('div', { class: 'step' }, ...inner);
};

export async function render(root) {
  const p = await dailyPlan();
  const min = Math.round(p.t.ms / 60000);
  const pct = Math.round(p.frac * 100);
  const todo = p.due + p.newAvail;
  const reviewsDone = p.due === 0;
  const newDone = p.newAvail === 0;

  root.append(
    h('div', { class: 'card hero' },
      h('div', { class: 'row' },
        h('div', {}, h('div', { class: 'muted small' }, 'Tagesziel'),
          h('b', { class: 'big-num' }, p.goal.type === 'min' ? `${min} / ${p.goal.n} Min` : `${p.t.count} / ${p.goal.n} Karten`)),
        h('div', { class: 'streak', title: `Bester Streak: ${p.streak.best}` },
          h('span', { 'aria-hidden': 'true' }, p.streak.todayDone ? '🔥' : '🕯️'),
          h('b', {}, String(p.streak.cur)), h('small', { class: 'muted' }, p.streak.cur === 1 ? 'Tag' : 'Tage'))),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Tagesziel', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
        h('i', { style: `width:${pct}%` })),
      todo
        ? h('a', { class: 'btn primary wide', href: '#/review' }, `Lernen (${todo} Karte${todo === 1 ? '' : 'n'})`)
        : h('a', { class: 'btn wide', href: '#/review/more' }, 'Alles erledigt · +5 neue Karten')),
    h('h3', {}, 'Heute'),
    h('div', { class: 'card steps' },
      step(reviewsDone, 'Wiederholungen', p.due ? `${p.due} fällig` : 'keine fällig', p.due ? '#/review' : null),
      step(newDone, 'Neue Karten', `${p.newDone} gelernt` + (p.newAvail ? ` · ${p.newAvail} offen` : ''), p.newAvail ? '#/review' : null),
      step(!!p.flags.lesson, 'Mini-Lektion', 'Grammatik oder Dialog', '#/grammar'),
      step(!!p.flags.shadow, 'Shadowing', '2 Minuten nachsprechen', '#/shadow')),
    p.leeches ? h('a', { class: 'card step warn-card', href: '#/review/leech' },
      h('span', { class: 'grow' }, h('b', {}, `Problemkarten (${p.leeches})`), h('small', { class: 'muted' }, 'Eigene Übungsrunde')),
      h('span', { class: 'muted' }, '›')) : null,
    h('div', { class: 'grid' }, TILES.map(([r, t, s]) =>
      h('a', { class: 'tile', href: '#/' + r }, h('b', {}, t), h('small', {}, s)))),
    h('p', { class: 'muted small', style: 'margin-top:16px' }, 'Version ' + CONFIG.version),
  );
}
