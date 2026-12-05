/**
 * The player's own game history: every finished game is kept on this device as a
 * game record, so players can look back at their games, export them, and (later,
 * and only if they agree) share them anonymously for the strategy study.
 *
 * Nothing here leaves the device. Sharing is a separate, opt-in step.
 */
import { loadRecord, parseRecord, splitRecords, type RuleOptions, type Variant } from '@fanorona/rules';

export interface ArchivedGame {
  /** Random id, fixed for one game so a game finished twice (after an undo) is stored once. */
  readonly id: string;
  /** When the game ended (ISO time). */
  readonly ended: string;
  readonly variant: Variant;
  /** 'computer': against the computer; 'local': two players on one device; 'import': from a file. */
  readonly mode: 'computer' | 'local' | 'import';
  /** Computer level, in games against the computer. */
  readonly level?: number;
  /** The human's colour in games against the computer (1 White, 2 Black). */
  readonly human?: 1 | 2;
  /** '1-0', '0-1' or '1/2-1/2'. */
  readonly result: string;
  /** How the game ended (GameResult reason). */
  readonly reason: string;
  /** Number of plies. */
  readonly plies: number;
  /** The game record, as shown in the Record dialog. */
  readonly record: string;
}

export const HISTORY_KEY = 'fanorona.games.v1';
/** Oldest games are dropped past this many (about 1 KB each). */
export const HISTORY_MAX = 2000;

export function newGameId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function listGames(storage: Storage = localStorage): ArchivedGame[] {
  try {
    const raw = storage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as ArchivedGame[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list: ArchivedGame[], storage: Storage): boolean {
  let keep = list.slice(-HISTORY_MAX);
  for (;;) {
    try {
      storage.setItem(HISTORY_KEY, JSON.stringify(keep));
      return true;
    } catch {
      // Storage full: drop the oldest tenth and try again.
      if (keep.length < 10) return false;
      keep = keep.slice(Math.ceil(keep.length / 10));
    }
  }
}

/** Add a game, or replace the one with the same id. Newest last. */
export function archiveGame(g: ArchivedGame, storage: Storage = localStorage): boolean {
  const list = listGames(storage).filter((x) => x.id !== g.id);
  list.push(g);
  return write(list, storage);
}

export function deleteGame(id: string, storage: Storage = localStorage): void {
  write(listGames(storage).filter((x) => x.id !== id), storage);
}

export function clearGames(storage: Storage = localStorage): void {
  storage.removeItem(HISTORY_KEY);
}

/** All games in one text file, oldest first, separated by blank lines (PGN style). */
export function exportGames(list: readonly ArchivedGame[]): string {
  return list.map((g) => g.record.trim() + '\n').join('\n');
}

/**
 * Read a file of records (one or many games) into archive entries. Games that do not
 * replay with the given rules are counted as failed, not thrown.
 */
export function importGames(
  text: string,
  options: Partial<RuleOptions>,
  storage: Storage = localStorage,
): { added: number; failed: number; skipped: number } {
  const have = new Set(listGames(storage).map((g) => g.record.trim()));
  let added = 0, failed = 0, skipped = 0;
  const list = listGames(storage);
  for (const rec of splitRecords(text)) {
    if (have.has(rec.trim())) {
      skipped++;
      continue;
    }
    try {
      const { game, variant, result } = loadRecord(rec, options);
      const r = game.result;
      list.push({
        id: newGameId(),
        ended: dateFromTag(parseRecord(rec).tags.Date),
        variant,
        mode: 'import',
        result: r ? (r.winner === 0 ? '1/2-1/2' : r.winner === 1 ? '1-0' : '0-1') : result,
        reason: r?.reason ?? 'unfinished',
        plies: game.history.length,
        record: rec,
      });
      have.add(rec.trim());
      added++;
    } catch {
      failed++;
    }
  }
  if (added) write(list, storage);
  return { added, failed, skipped };
}

function dateFromTag(d: string | undefined): string {
  const m = d?.match(/^(\d{4})[.-](\d\d)[.-](\d\d)/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T12:00:00.000Z` : new Date().toISOString();
}

/** Tags kept when a game is shared: the rules and the result, nothing about the people. */
const SHARED_TAGS = ['Variant', 'Vela', 'Setup', 'FEN', 'Result'];

/**
 * The anonymous form of a game, for the opt-in sharing: rule tags, the opponent type
 * (human or computer level), the month, and the moves. Names, exact date and time are dropped.
 */
export function anonymousRecord(g: ArchivedGame): string {
  const rec = parseRecord(g.record);
  const tags: Record<string, string> = {};
  for (const k of SHARED_TAGS) if (rec.tags[k] !== undefined) tags[k] = rec.tags[k];
  const comp = `Computer level ${g.level ?? '?'}`;
  if (g.mode === 'computer') {
    tags.White = g.human === 1 ? 'Human' : comp;
    tags.Black = g.human === 2 ? 'Human' : comp;
  } else {
    tags.White = 'Human';
    tags.Black = 'Human';
  }
  tags.Month = g.ended.slice(0, 7);
  tags.Termination = g.reason;
  const head = Object.entries(tags).map(([k, v]) => `[${k} "${v}"]`).join('\n');
  // Rebuild the move text from the parsed moves: drops any comments players wrote.
  let body = '';
  // Move numbers only from the usual start (a FEN may give Black the first move); they are optional.
  rec.moves.forEach((m, i) => {
    if (i % 2 === 0 && !tags.FEN) body += `${i / 2 + 1}. `;
    body += m + ' ';
  });
  return `${head}\n\n${body}${rec.result}\n`;
}
