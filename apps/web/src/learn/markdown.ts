/** The learning guide as Markdown (docs/learn.md), generated from the same content as the Learn page. */
import { applyMove, parseFen, parseLegal, withDefaults, type Position } from '@fanorona/rules';
import { LESSONS, PARTS, type Block, type Diagram, type Puzzle } from './content';

/** The board as text: W white, B black, lowercase for a Fanoron-telo stone not moved yet. */
export function textBoard(pos: Position): string {
  const { width: w, height: h } = pos.geo;
  const rows: string[] = [];
  for (let r = h - 1; r >= 0; r--) {
    let s = `${r + 1}  `;
    for (let f = 0; f < w; f++) {
      const c = r * w + f;
      const v = pos.board[c];
      const fresh = pos.variant === 'telo' && (pos.unmoved & (1 << c)) !== 0;
      s += (v === 1 ? (fresh ? 'w' : 'W') : v === 2 ? (fresh ? 'b' : 'B') : '.') + (f < w - 1 ? ' ' : '');
    }
    rows.push(s);
  }
  rows.push('   ' + 'abcdefghi'.slice(0, w).split('').join(' '));
  return rows.join('\n');
}

const side = (pos: Position) => (pos.turn === 1 ? 'White' : 'Black');

/** Move list with numbers: "1. d3-e3A e7-..." starting from the position's move number and side. */
export function numbered(start: Position, moves: string[], opts = withDefaults()): string {
  let pos = start;
  const out: string[] = [];
  moves.forEach((m, i) => {
    if (pos.turn === 1) out.push(`${pos.moveNumber}. ${m}`);
    else out.push(i === 0 ? `${pos.moveNumber}...${m}` : m);
    const mv = parseLegal(pos, opts, m);
    if (!mv) throw new Error(`Illegal move ${m}`);
    pos = applyMove(pos, mv, opts).position;
  });
  return out.join(' ');
}

const inline = (t: string) => t;

function diagram(b: Diagram): string {
  const opts = withDefaults(b.options);
  const pos = parseFen(b.fen);
  let s = '```\n' + textBoard(pos) + '\n```\n\n*' + b.caption + '*';
  if (b.marks?.length) s += ` (Points marked: ${b.marks.join(', ')}.)`;
  if (b.moves?.length) {
    s += '\n\n' + (b.startNote ? b.startNote + ' ' : '') + '**' + numbered(pos, b.moves, opts) + '**';
    const notes = b.notes ?? [];
    let p = pos;
    const lines: string[] = [];
    b.moves.forEach((m, i) => {
      const label = p.turn === 1 ? `${p.moveNumber}. ${m}` : `${p.moveNumber}...${m}`;
      if (notes[i]) lines.push(`- ${label}: ${notes[i]}`);
      p = applyMove(p, parseLegal(p, opts, m)!, opts).position;
    });
    if (lines.length) s += '\n\n' + lines.join('\n');
    if (b.moves.length > 1 || lines.length) s += '\n\nFinal position:\n\n```\n' + textBoard(p) + '\n```';
    else s += '\n\nAfter the move:\n\n```\n' + textBoard(p) + '\n```';
  }
  return s;
}

function puzzle(b: Puzzle): string {
  const pos = parseFen(b.fen);
  let s = '**Your move** (' + side(pos) + ' to play): ' + inline(b.prompt) + '\n\n```\n' + textBoard(pos) + '\n```\n\n';
  s += `<details><summary>Hint and answer</summary>\n\nHint: ${b.hint}\n\nAnswer: **${b.accept.join('** or **')}**. ${b.success}`;
  if (b.then?.length) s += ` The game goes on ${numbered(applyMove(pos, parseLegal(pos, withDefaults(b.options), b.accept[0])!, withDefaults(b.options)).position, b.then, withDefaults(b.options))}. ${b.thenNote ?? ''}`;
  return s.trimEnd() + '\n\n</details>';
}

function block(b: Block): string {
  switch (b.kind) {
    case 'p': return b.text;
    case 'tip': return '> **Tip.** ' + b.text;
    case 'list': return b.items.map((it, i) => (b.ordered ? `${i + 1}. ` : '- ') + it).join('\n');
    case 'table': {
      const head = `| ${b.head.join(' | ')} |\n| ${b.head.map(() => '---').join(' | ')} |\n`;
      return (b.caption ? `*${b.caption}*\n\n` : '') + head + b.rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
    }
    case 'diagram': return diagram(b);
    case 'puzzle': return puzzle(b);
  }
}

export function guideMarkdown(): string {
  const out: string[] = [
    '# Learn Fanorona',
    '',
    '<!-- Generated from apps/web/src/learn/content.ts by apps/web/test/learn.test.ts (UPDATE_LEARN=1 npm test). Edit the content file, not this one. -->',
    '',
    'A guide to the three Fanorona games, from the first rules to strategy. The same lessons, with boards you can step through and puzzles you can play, are in the app under **Learn**: <https://heritiana-ankatso.github.io/Fanorona/learn.html>.',
    '',
    'Boards are drawn from White\'s side: `W` is a white stone, `B` a black stone, `.` an empty point. In Fanoron-telo a lowercase `w` or `b` is a stone that has not moved since it was placed.',
    '',
    '## Contents',
    '',
  ];
  for (const part of PARTS) {
    out.push(`- **${part}**`);
    for (const l of LESSONS.filter((x) => x.part === part)) out.push(`  - [${l.title}](#${l.id}): ${l.summary}`);
  }
  for (const part of PARTS) {
    out.push('', `## ${part}`);
    for (const l of LESSONS.filter((x) => x.part === part)) {
      out.push('', `<a id="${l.id}"></a>`, '', `### ${l.title}`, '');
      out.push(l.blocks.map(block).join('\n\n'));
    }
  }
  return out.join('\n') + '\n';
}
