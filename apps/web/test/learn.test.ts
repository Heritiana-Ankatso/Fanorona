import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { applyMove, legalMoves, parseFen, parseLegal, positionResult, toPointPath, withDefaults, type Color, type Position, type RuleOptions } from '@fanorona/rules';
import { LESSONS, type Puzzle } from '../src/learn/content';
import { guideMarkdown } from '../src/learn/markdown';

/** Can `me` force a win within `d` plies? */
function wins(p: Position, o: RuleOptions, me: Color, d: number): boolean {
  const r = positionResult(p, o);
  if (r) return r.winner === me;
  if (d === 0) return false;
  const ms = legalMoves(p, o);
  if (p.turn === me) return ms.some((m) => wins(applyMove(p, m, o).position, o, me, d - 1));
  return ms.every((m) => wins(applyMove(p, m, o).position, o, me, d - 1));
}

/** Net material (my stones minus theirs) after `d` more plies of best play by both sides. */
function material(p: Position, o: RuleOptions, me: Color, d: number): number {
  const r = positionResult(p, o);
  if (r) return r.winner === me ? 100 : r.winner ? -100 : count(p, me) - count(p, (3 - me) as Color);
  if (d === 0) return count(p, me) - count(p, (3 - me) as Color);
  const vals = legalMoves(p, o).map((m) => material(applyMove(p, m, o).position, o, me, d - 1));
  return p.turn === me ? Math.max(...vals) : Math.min(...vals);
}

function count(p: Position, c: Color): number {
  return p.board.filter((x) => x === c).length;
}

function expected(pz: Puzzle): string[] | null {
  const o = withDefaults(pz.options);
  const pos = parseFen(pz.fen);
  const all = legalMoves(pos, o).map((m) => ({ text: toPointPath(pos, m), after: applyMove(pos, m, o) }));
  const me = pos.turn;
  const them = (3 - me) as Color;
  switch (pz.check.type) {
    case 'max-capture': {
      const max = Math.max(...all.map((x) => x.after.captured.length));
      return all.filter((x) => x.after.captured.length === max).map((x) => x.text);
    }
    case 'win': {
      const d = pz.check.plies;
      return all.filter((x) => wins(x.after.position, o, me, d)).map((x) => x.text);
    }
    case 'safe': {
      const d = pz.check.plies;
      return all.filter((x) => !wins(x.after.position, o, them, d)).map((x) => x.text);
    }
    case 'gain': {
      const now = count(pos, me) - count(pos, them);
      const { plies: d, stones: n } = pz.check;
      return all.filter((x) => material(x.after.position, o, me, d) >= now + n).map((x) => x.text);
    }
    case 'given':
      return null;
  }
}

const diagrams = LESSONS.flatMap((l) => l.blocks.filter((b) => b.kind === 'diagram').map((b) => ({ l, b })));
const puzzles = LESSONS.flatMap((l) => l.blocks.filter((b): b is Puzzle => b.kind === 'puzzle').map((b) => ({ l, b })));

describe('learning guide', () => {
  it('has unique lesson and puzzle ids', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    expect(new Set(puzzles.map((p) => p.b.id)).size).toBe(puzzles.length);
  });

  it.each(diagrams.map((d, i) => [i, d.l.id, d.b] as const))('diagram %i (%s) plays legally', (_i, _id, b) => {
    if (b.kind !== 'diagram') return;
    const o = withDefaults(b.options);
    let pos = parseFen(b.fen);
    if (b.notes) expect(b.notes.length).toBe(b.moves?.length ?? 0);
    for (const m of b.moves ?? []) {
      const mv = parseLegal(pos, o, m);
      expect(mv, `${m} in ${b.caption}`).not.toBeNull();
      expect(toPointPath(pos, mv!)).toBe(m);
      pos = applyMove(pos, mv!, o).position;
    }
  });

  it.each(puzzles.map((p) => [p.b.id, p.b] as const))('puzzle %s has exactly the right answers', (_id, pz) => {
    const o = withDefaults(pz.options);
    let pos = parseFen(pz.fen);
    for (const a of pz.accept) expect(parseLegal(pos, o, a), a).not.toBeNull();
    const exp = expected(pz);
    if (exp) expect([...pz.accept].sort()).toEqual([...exp].sort());
    if (pz.then) {
      pos = applyMove(pos, parseLegal(pos, o, pz.accept[0])!, o).position;
      for (const m of pz.then) {
        const mv = parseLegal(pos, o, m);
        expect(mv, m).not.toBeNull();
        pos = applyMove(pos, mv!, o).position;
      }
    }
  });

  it('docs/learn.md is up to date (UPDATE_LEARN=1 to rewrite)', () => {
    const url = new URL('../../../docs/learn.md', import.meta.url);
    const md = guideMarkdown();
    if (process.env.UPDATE_LEARN) writeFileSync(url, md);
    expect(readFileSync(url, 'utf8')).toBe(md);
  });
});
