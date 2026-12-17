// Mini-Lektionen (Grammatik, Dialoge): Fortschritt merken, Tagesflag "lesson" setzen, Zeit fürs Tagesziel buchen.
// kv "lessons": {<id>: {n: Durchgänge, ts, best?}}
import { kvGet, kvSet } from './db.js';
import { activity, setFlag } from './plan.js';
import { toast } from './ui.js';

export const lessonTimer = () => activity('lesson');

export const lessons = () => kvGet('lessons', {});

/** Lektion abschließen. extra z. B. {best: 0.8}. Gibt true zurück, wenn das Tagesziel dadurch erreicht wurde. */
export async function finishLesson(id, act, extra = {}) {
  const all = await lessons();
  const old = all[id] || { n: 0 };
  all[id] = { ...old, ...extra, n: old.n + 1, ts: Date.now() };
  if (extra.best != null) all[id].best = Math.max(old.best || 0, extra.best);
  await kvSet('lessons', all);
  await setFlag('lesson');
  const reached = await act.flush();
  toast(reached ? '🎉 Tagesziel erreicht!' : '✓ Mini-Lektion für heute erledigt');
  return reached;
}

export const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
