/**
 * Opt-in, anonymous sharing of finished games for the Fanorona study (docs/game-collection.md).
 *
 * Off until the player says yes. Only the anonymous record is sent: the moves, the kind of game,
 * the result, the computer level, the month, and the rule options that differ from the defaults.
 * No name, account, device id or exact time. The receiver is a Google Apps Script web app that
 * appends each game to a private Google Sheet (backend/share-receiver/Code.gs).
 */
import { DEFAULT_OPTIONS, type RuleOptions } from '@fanorona/rules';

/** The receiver's web app URL. Empty: sharing is not offered at all. */
export const SHARE_URL = '';

export const SHARE_KEY = 'fanorona.share.v1';
/** Ask after this many of the player's own finished games. */
export const ASK_AFTER = 3;

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

export interface ShareState {
  /** The player's answer; null = not asked yet. */
  choice: 'yes' | 'no' | null;
  /** Ids of games already sent (newest last, capped). */
  sent: string[];
  /** Games waiting to be sent (offline, or the send failed). */
  pending: { id: string; body: string }[];
}

export function shareState(storage: Storage = localStorage): ShareState {
  try {
    const raw = storage.getItem(SHARE_KEY);
    if (raw) return { choice: null, sent: [], pending: [], ...(JSON.parse(raw) as Partial<ShareState>) };
  } catch {
    /* fall through */
  }
  return { choice: null, sent: [], pending: [] };
}

function put(s: ShareState, storage: Storage): void {
  try {
    storage.setItem(SHARE_KEY, JSON.stringify({ ...s, sent: s.sent.slice(-1000), pending: s.pending.slice(-50) }));
  } catch {
    /* storage full: sharing is best effort */
  }
}

export function sharingAvailable(url = SHARE_URL): boolean {
  return !!url;
}

export function setShareChoice(choice: 'yes' | 'no', storage: Storage = localStorage): void {
  const s = shareState(storage);
  // Saying no drops anything not yet sent.
  put({ ...s, choice, pending: choice === 'yes' ? s.pending : [] }, storage);
}

export function shouldAskToShare(ownFinishedGames: number, storage: Storage = localStorage, url = SHARE_URL): boolean {
  return sharingAvailable(url) && shareState(storage).choice === null && ownFinishedGames >= ASK_AFTER;
}

/** Rule options that differ from the defaults, so the game can be replayed exactly. */
export function changedOptions(opts: RuleOptions): Partial<RuleOptions> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(opts)) {
    if ((DEFAULT_OPTIONS as unknown as Record<string, unknown>)[k] !== v) out[k] = v;
  }
  return out as Partial<RuleOptions>;
}

/** The text sent for one game. */
export function shareBody(record: string, opts: RuleOptions): string {
  return JSON.stringify({ v: 1, app: APP_VERSION, options: changedOptions(opts), record });
}

/** Queue a finished game (if the player agreed and it was not sent before) and try to send. */
export function shareGame(
  id: string, body: string, storage: Storage = localStorage, url = SHARE_URL, post: typeof fetch = fetch,
): Promise<void> {
  const s = shareState(storage);
  if (!sharingAvailable(url) || s.choice !== 'yes' || s.sent.includes(id)) return Promise.resolve();
  s.pending = s.pending.filter((p) => p.id !== id);
  s.pending.push({ id, body });
  put(s, storage);
  return flushShared(storage, url, post);
}

/** Send the games waiting to be sent. A game stays queued when the network fails. */
export async function flushShared(storage: Storage = localStorage, url = SHARE_URL, post: typeof fetch = fetch): Promise<void> {
  const s = shareState(storage);
  if (!sharingAvailable(url) || s.choice !== 'yes' || !s.pending.length) return;
  for (const p of [...s.pending]) {
    try {
      // text/plain and no-cors: a "simple" request, so the browser sends it without a preflight
      // (Apps Script cannot answer one). The answer cannot be read; a network error throws.
      await post(url, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: p.body });
      const now = shareState(storage);
      now.pending = now.pending.filter((x) => x.id !== p.id);
      now.sent.push(p.id);
      put(now, storage);
    } catch {
      return; // offline: try again later
    }
  }
}
