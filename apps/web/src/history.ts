/**
 * Saved games: every game played in the app, kept on the device (localStorage) so it can be
 * reviewed, analysed, continued or exported later, as chess apps keep a game archive.
 * A game is saved under its id when it ends, and when another game replaces it unfinished.
 */
import type { Color, GameResult, RuleOptions, Variant } from '@fanorona/rules';

export const HISTORY_KEY = 'fanorona.games.v1';
/** Oldest games are dropped past this many, to stay well inside the storage quota. */
export const HISTORY_MAX = 300;

export interface SavedGame {
  id: string;
  /** When the game started (ISO time). */
  started: string;
  /** When it was last saved (ISO time). */
  saved: string;
  variant: Variant;
  mode: 'local' | 'computer';
  level: number;
  humanColor: Color;
  options: RuleOptions;
  vela: Color | 0;
  /** Start position when it is not the usual one (imported records). */
  fen?: string;
  names?: Partial<Record<Color, string>>;
  /** Moves in stored (direction) notation. */
  moves: string[];
  /** Result, or null for a game left unfinished. */
  result: GameResult | null;
  /** Resignation or agreement: has to be replayed with finish(). */
  ended?: GameResult | null;
  imported?: boolean;
}

export function newGameId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function loadHistory(): SavedGame[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as SavedGame[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function store(list: SavedGame[]): void {
  // On a full quota, drop the oldest games until it fits.
  for (let keep = Math.min(list.length, HISTORY_MAX); keep >= 0; keep = Math.floor(keep * 0.8)) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, keep)));
      return;
    } catch {
      if (keep === 0) return;
    }
  }
}

/** Saves a game, newest first, replacing an earlier save of the same game. */
export function upsertGame(g: SavedGame): void {
  const list = loadHistory().filter((x) => x.id !== g.id);
  list.unshift(g);
  list.sort((a, b) => (a.started < b.started ? 1 : a.started > b.started ? -1 : 0));
  store(list);
}

export function deleteGame(id: string): void {
  store(loadHistory().filter((x) => x.id !== id));
}

export function clearHistory(): void {
  store([]);
}

export type Outcome = 'win' | 'loss' | 'draw' | 'unfinished';

/** The game's outcome for the person using the app (White's view in two-player games). */
export function outcomeOf(g: SavedGame): Outcome {
  if (!g.result) return 'unfinished';
  if (g.result.winner === 0) return 'draw';
  const me = g.mode === 'computer' ? g.humanColor : 1;
  return g.result.winner === me ? 'win' : 'loss';
}

export interface LevelRecord {
  level: number;
  win: number;
  draw: number;
  loss: number;
}

/** Results against the computer, per game and level (finished games only). */
export function recordVsComputer(list: SavedGame[], variant: Variant): LevelRecord[] {
  const by = new Map<number, LevelRecord>();
  for (const g of list) {
    if (g.mode !== 'computer' || g.variant !== variant || !g.result || g.imported) continue;
    let r = by.get(g.level);
    if (!r) by.set(g.level, (r = { level: g.level, win: 0, draw: 0, loss: 0 }));
    r[outcomeOf(g) as 'win' | 'draw' | 'loss']++;
  }
  return [...by.values()].sort((a, b) => a.level - b.level);
}

/**
 * Tags for the anonymous form of a game, for the planned opt-in sharing (not switched on):
 * the opponent type, the month and how the game ended. With Game.toRecord(), which adds only
 * the rule tags (Variant, Vela, Setup, FEN) and the result, nothing about the people is written:
 * no names, exact date or time, comments, account or device id.
 */
export function anonymousTags(g: SavedGame): Record<string, string> {
  const comp = `Computer level ${g.level}`;
  const human = (c: Color) => (g.mode !== 'computer' || g.humanColor === c ? 'Human' : comp);
  return {
    White: human(1 as Color),
    Black: human(2 as Color),
    Month: g.started.slice(0, 7),
    Termination: g.result?.reason ?? 'unfinished',
  };
}
