import '../style.css';
import './learn.css';
import { applyTheme, loadPrefs } from '../prefs';
import { LESSONS, PARTS, type Lesson } from './content';
import { mountDiagram, mountPuzzle, rich } from './board';
import { lang, t, translateDom } from '../i18n';
import { localizeLesson, tl } from './localize';

/** Lessons in the interface language; `part` stays English (it groups them), shown through tl. */
const LOCAL = LESSONS.map(localizeLesson);

const KEY = 'fanorona.learn.v1';
interface Progress { solved: string[]; last?: string }

function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { solved: [], ...(JSON.parse(raw) as Partial<Progress>) };
  } catch { /* storage unavailable */ }
  return { solved: [] };
}
function saveProgress(): void {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* storage unavailable */ }
}

const progress = loadProgress();
const GAME_TAG: Record<Lesson['game'], string> = { all: '', telo: 'Fanoron-telo', dimy: 'Fanoron-dimy', tsivy: 'Fanoron-tsivy' };
const $ = (s: string) => document.querySelector(s) as HTMLElement;

const puzzleIds = (l: Lesson) => l.blocks.flatMap((b) => (b.kind === 'puzzle' ? [b.id] : []));

function renderNav(current: string): void {
  const nav = $('#learn-nav');
  const total = LESSONS.flatMap(puzzleIds);
  const done = total.filter((id) => progress.solved.includes(id)).length;
  let h = `<p class="ln-progress">${t('{done} of {n} puzzles solved', { done: `<b>${done}</b>`, n: total.length })}</p>`;
  for (const part of PARTS) {
    h += `<h2>${tl(part)}</h2><ol>`;
    for (const l of LOCAL.filter((x) => x.part === part)) {
      const ids = puzzleIds(l);
      const all = ids.length > 0 && ids.every((id) => progress.solved.includes(id));
      h += `<li><a href="#${l.id}"${l.id === current ? ' aria-current="page"' : ''}><span>${l.title}</span>${all ? `<i class="ln-done" title="${t('Puzzles solved')}">✓</i>` : ''}</a></li>`;
    }
    h += '</ol>';
  }
  nav.innerHTML = h;
}

function render(): void {
  const id = location.hash.slice(1);
  const idx = Math.max(0, LESSONS.findIndex((l) => l.id === id));
  const lesson = LOCAL[idx];
  progress.last = lesson.id;
  saveProgress();
  renderNav(lesson.id);
  const art = $('#lesson');
  art.innerHTML = '';
  const head = document.createElement('header');
  head.innerHTML = `<p class="ls-part">${tl(lesson.part)}${GAME_TAG[lesson.game] && !lesson.part.includes(GAME_TAG[lesson.game]) ? ` · ${GAME_TAG[lesson.game]}` : ''}</p><h2>${lesson.title}</h2>`;
  art.append(head);
  for (const b of lesson.blocks) {
    switch (b.kind) {
      case 'p': { const e = document.createElement('p'); e.innerHTML = rich(b.text); art.append(e); break; }
      case 'tip': { const e = document.createElement('aside'); e.className = 'ls-tip'; e.innerHTML = `<b>${t('Tip')}</b> ${rich(b.text)}`; art.append(e); break; }
      case 'list': {
        const e = document.createElement(b.ordered ? 'ol' : 'ul');
        for (const it of b.items) { const li = document.createElement('li'); li.innerHTML = rich(it); e.append(li); }
        art.append(e);
        break;
      }
      case 'table': {
        const wrap = document.createElement('div');
        wrap.className = 'ls-table';
        wrap.innerHTML = `<table>${b.caption ? `<caption>${rich(b.caption)}</caption>` : ''}<thead><tr>${b.head.map((x) => `<th>${rich(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((x) => `<td>${rich(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        art.append(wrap);
        break;
      }
      case 'diagram': mountDiagram(art, b); break;
      case 'puzzle':
        mountPuzzle(art, b, progress.solved.includes(b.id), () => {
          if (!progress.solved.includes(b.id)) { progress.solved.push(b.id); saveProgress(); renderNav(lesson.id); }
        });
        break;
    }
  }
  const pager = document.createElement('nav');
  pager.className = 'ls-pager';
  pager.setAttribute('aria-label', t('Previous and next lesson'));
  const prev = LOCAL[idx - 1];
  const next = LOCAL[idx + 1];
  pager.innerHTML =
    (prev ? `<a class="button" href="#${prev.id}"><small>${t('Previous')}</small>${prev.title}</a>` : '<span></span>') +
    (next ? `<a class="button primary" href="#${next.id}"><small>${t('Next')}</small>${next.title}</a>` : `<a class="button primary" href="./index.html"><small>${t('Done')}</small>${t('Play a game')}</a>`);
  art.append(pager);
}

function init(): void {
  applyTheme(loadPrefs());
  document.documentElement.lang = lang;
  translateDom();
  if (!location.hash && progress.last && LESSONS.some((l) => l.id === progress.last)) history.replaceState(null, '', `#${progress.last}`);
  render();
  window.addEventListener('hashchange', () => {
    render();
    document.body.classList.remove('nav-open');
    $('#btn-contents').setAttribute('aria-expanded', 'false');
    window.scrollTo({ top: 0 });
    $('#lesson').focus({ preventScroll: true });
  });
  $('#btn-contents').addEventListener('click', () => {
    const open = document.body.classList.toggle('nav-open');
    $('#btn-contents').setAttribute('aria-expanded', String(open));
  });
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

init();
