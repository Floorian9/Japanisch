// Start, Hash-Router, Navigation, Service-Worker-Registrierung.
import { CONFIG } from '../config.js';
import { h, loadPrefs, toast } from './ui.js';
import { refreshCtx } from './plan.js';
import { stop as stopTts } from './tts.js';
import { abortListen, stopPlayback } from './speech.js';

const ROUTES = {
  home: ['Start', '🏠'],
  review: ['Üben', '🔁'],
  kana: ['Kana', 'あ'],
  vocab: ['Wörter', '📖'],
  kanji: ['Kanji', '漢'],
  grammar: ['Grammatik', '📝'],
  dialog: ['Dialoge', '💬'],
  shadow: ['Shadowing', '🗣️'],
  minpairs: ['Minimalpaare', '👂'],
  diktat: ['Diktat', '✍️'],
  stats: ['Statistik', '📊'],
  settings: ['Mehr', '⚙️'],
};
const NAV = ['home', 'review', 'kana', 'vocab', 'settings'];

const app = document.getElementById('app');
const nav = document.getElementById('nav');
let token = 0;

async function route() {
  const name = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'home';
  const key = ROUTES[name] ? name : 'home';
  const mine = ++token;
  stopTts(); abortListen(); stopPlayback();
  document.getElementById('title').textContent = ROUTES[key][0];
  document.title = ROUTES[key][0] + ' – Japanisch';
  nav.querySelectorAll('a').forEach((a) => {
    if (a.dataset.r === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  try {
    const mod = await import(`./views/${key}.js`);
    if (mine !== token) return;
    app.replaceChildren();
    await mod.render(app, location.hash.split('/').slice(2));
  } catch (e) {
    console.error(e);
    app.replaceChildren(h('div', { class: 'card' }, 'Fehler beim Laden: ' + e.message));
  }
  window.scrollTo(0, 0);
}

function buildNav() {
  nav.replaceChildren(...NAV.map((k) =>
    h('a', { href: '#/' + k, dataset: { r: k } }, h('span', { class: 'ic', lang: 'ja' }, ROUTES[k][1]), ROUTES[k][0])));
}

async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(CONFIG.version));
  const offer = (w) => toast('Update verfügbar', { label: 'Neu laden', fn: () => w.postMessage('SKIP_WAITING') });
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
    });
  });
  // Beim Zurückkehren in die App nach Updates suchen (installierte PWAs werden selten neu „navigiert“).
  const check = () => { if (!document.hidden) reg.update().catch(() => {}); };
  document.addEventListener('visibilitychange', check);
  setInterval(check, 60 * 60000);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    location.reload();
  });
}

export { ROUTES };

await loadPrefs();
await refreshCtx().catch((e) => console.warn('ctx', e));
buildNav();
window.addEventListener('hashchange', route);
route();
registerSW().catch((e) => console.warn('SW', e));
// Dauerhaften Speicher anfragen, damit Chrome IndexedDB (Karten, Audio-Cache) nicht von sich aus räumt.
navigator.storage?.persist?.().catch(() => {});
