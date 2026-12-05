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
