/**
 * The Learn page in the interface language (Settings › Language): lesson text is
 * translated by its English text (lang-fr.ts, lang-mg.ts); a text with no
 * translation stays in English. Moves, points and game names are never translated.
 */
import { lang } from '../i18n';
import type { Block, Lesson } from './content';
import { LEARN_FR } from './lang-fr';
import { LEARN_MG } from './lang-mg';

const DICT: Record<string, Record<string, string>> = { en: {}, fr: LEARN_FR, mg: LEARN_MG };

/** One lesson text in the interface language. */
export const tl = (s: string): string => DICT[lang]?.[s] ?? s;

const opt = (s: string | undefined) => (s === undefined ? s : tl(s));

export function localizeBlock<B extends Block>(b: B): B {
  const x = { ...b } as Record<string, unknown>;
  for (const k of ['text', 'caption', 'startNote', 'prompt', 'success', 'hint', 'thenNote']) {
    if (typeof x[k] === 'string') x[k] = opt(x[k] as string);
  }
  for (const k of ['items', 'notes', 'head']) {
    if (Array.isArray(x[k])) x[k] = (x[k] as string[]).map((s) => (s ? tl(s) : s));
  }
  if (Array.isArray(x.rows)) x.rows = (x.rows as string[][]).map((r) => r.map((s) => (s ? tl(s) : s)));
  return x as B;
}

export function localizeLesson(l: Lesson): Lesson {
  return { ...l, title: tl(l.title), summary: tl(l.summary), blocks: l.blocks.map(localizeBlock) };
}
