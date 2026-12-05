/**
 * Interface languages: English (the keys), French and Malagasy.
 * t('English text {n}', { n }) returns the text in the chosen language; a text with no
 * translation stays in English. Static text in the HTML is translated by translateDom().
 * Game names (Fanoron-telo, Fanoron-dimy, Fanoron-tsivy, Sivy), "vela" and "Laka" are not translated.
 */
import { FR } from './fr';
import { MG } from './mg';

export type Lang = 'en' | 'fr' | 'mg';
export const LANGS: { code: Lang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'Français' },
  { code: 'mg', name: 'Malagasy' },
];
const DICTS: Record<Lang, Record<string, string>> = { en: {}, fr: FR, mg: MG };
const KEY = 'fanorona.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'fr' || saved === 'mg') return saved;
  } catch {
    /* no storage */
  }
  for (const l of navigator.languages ?? [navigator.language]) {
    const c = l.slice(0, 2).toLowerCase();
    if (c === 'mg' || c === 'fr' || c === 'en') return c;
  }
  return 'en';
}

export let lang: Lang = typeof navigator === 'undefined' ? 'en' : detect();

export function setLang(l: Lang): void {
  lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* not remembered */
  }
}

/** Translates an English text; {name} placeholders are filled from params. */
export function t(en: string, params?: Record<string, string | number>): string {
  let s = DICTS[lang][en] ?? en;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  return s;
}

/** Singular or plural text, by count: tn(n, '{n} move', '{n} moves'). French counts 0 and 1 as singular. */
export function tn(n: number, one: string, many: string, params?: Record<string, string | number>): string {
  const single = lang === 'fr' ? n <= 1 : n === 1;
  return t(single ? one : many, { n, ...params });
}

const ATTRS = ['title', 'aria-label', 'placeholder', 'aria-roledescription'];

/** Translates the page's static text: whole text nodes and a few attributes, matched exactly. */
export function translateDom(root: ParentNode = document): void {
  if (lang === 'en') return;
  const dict = DICTS[lang];
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue ?? '';
    const key = raw.trim().replace(/\s+/g, ' ');
    if (!key || !(key in dict)) continue;
    const lead = raw.match(/^\s*/)![0];
    const trail = raw.match(/\s*$/)![0];
    n.nodeValue = lead + dict[key] + trail;
  }
  for (const el of (root as ParentNode).querySelectorAll<HTMLElement>('*')) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && v in dict) el.setAttribute(a, dict[v]);
    }
    // Mixed text and markup, translated as a whole.
    const k = el.dataset.i18nHtml;
    if (k && k in dict) el.innerHTML = dict[k];
  }
  document.documentElement.lang = lang;
}
