import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { FR } from '../src/i18n/fr';
import { MG } from '../src/i18n/mg';

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

/** Every quoted text passed straight to t(), tn() or tr() in the app code. */
function calledKeys(): string[] {
  const keys = new Set<string>();
  for (const f of ['main.ts', 'analysis.ts']) {
    for (const m of src(f).matchAll(/\b(?:t|tn|tr)\(\s*(?:\w+,\s*)?'((?:[^'\\]|\\.)+)'/g)) keys.add(m[1].replace(/\\'/g, "'"));
    // The second text of a ternary inside t(): t(a ? 'x' : 'y').
    for (const m of src(f).matchAll(/\b(?:t|tn|tr)\([^()]*?\? '((?:[^'\\]|\\.)+)' : '((?:[^'\\]|\\.)+)'/g)) {
      keys.add(m[1].replace(/\\'/g, "'"));
      keys.add(m[2].replace(/\\'/g, "'"));
    }
  }
  return [...keys];
}

describe('interface languages', () => {
  it('French and Malagasy translate the same texts', () => {
    expect(Object.keys(MG).sort()).toEqual(Object.keys(FR).sort());
  });

  it('every text the app translates has a French and a Malagasy version', () => {
    const keys = calledKeys();
    expect(keys.length).toBeGreaterThan(80);
    expect(keys.filter((k) => !(k in FR))).toEqual([]);
  });

  it('keeps the placeholders of each text', () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [k, v] of Object.entries(FR)) expect(ph(v), k).toBe(ph(k));
    for (const [k, v] of Object.entries(MG)) expect(ph(v), k).toBe(ph(k));
  });

  it('never writes "tsivy" on its own', () => {
    for (const v of [...Object.values(FR), ...Object.values(MG)]) expect(v).not.toMatch(/(^|[^-])\btsivy\b/i);
  });
});

describe('Learn page languages', () => {
  it('translates every lesson text, keeping moves and markup', async () => {
    const { LESSONS, PARTS } = await import('../src/learn/content');
    const { LEARN_FR } = await import('../src/learn/lang-fr');
    const { LEARN_MG } = await import('../src/learn/lang-mg');
    const texts = new Set<string>(PARTS);
    for (const l of LESSONS) {
      texts.add(l.title);
      texts.add(l.summary);
      for (const b of l.blocks as unknown as Record<string, unknown>[]) {
        for (const k of ['text', 'caption', 'startNote', 'prompt', 'success', 'hint', 'thenNote']) if (typeof b[k] === 'string') texts.add(b[k] as string);
        for (const k of ['items', 'notes', 'head']) if (Array.isArray(b[k])) for (const x of b[k] as string[]) if (x) texts.add(x);
        if (Array.isArray(b.rows)) for (const r of b.rows as string[][]) for (const x of r) if (x) texts.add(x);
      }
    }
    const code = (s: string) => (s.match(/`[^`]+`/g) ?? []).sort().join(' ');
    for (const [name, d] of [['fr', LEARN_FR], ['mg', LEARN_MG]] as const) {
      expect([...texts].filter((s) => !(s in d)), name).toEqual([]);
      for (const s of texts) expect(code(d[s]), `${name}: ${s}`).toBe(code(s));
    }
  });
});
