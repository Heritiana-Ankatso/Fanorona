/**
 * Two-device games: the client side of the host phone's game server
 * (apps/web/android/.../GameServer.java). Both phones, the host's own app included, use it.
 *
 * The host's app shows a QR code with `http://IP:PORT/?join=KEY`. That address serves this web
 * app, so any phone can play in its browser; on Android the page first offers to open the
 * installed app with `fanorona://join?h=IP:PORT&k=KEY`.
 */
import type { Color, GameResult, RuleOptions, Variant } from '@fanorona/rules';

export const PACKAGE = 'mg.fanorona.app';

/** What the host chose for the game; the server keeps it as given. */
export interface NetSetup {
  variant: Variant;
  options: Partial<RuleOptions>;
  vela: Color | 0;
}

export interface NetState {
  v: number;
  game: number;
  seat: 'host' | 'guest';
  /** This device's colour. */
  color: Color;
  hostColor: Color;
  setup: NetSetup | null;
  moves: string[];
  end: GameResult | null;
  /** Colour that offers a draw, or 0. */
  offer: Color | 0;
  /** Someone has the guest seat. */
  guest: boolean;
  /** The other device was heard from in the last 30 seconds. */
  online: boolean;
}

/** Where to reach a game: the server's address (no trailing slash) and the game's key. */
export interface NetTarget {
  base: string;
  key: string;
}

const VARIANTS = ['telo', 'dimy', 'tsivy'];
const REASONS = ['all-captured', 'blockade', 'vela', 'move-limit', 'three-in-a-row', 'repetition', 'no-capture-limit', 'agreement', 'resignation'];
const color = (c: unknown): Color | 0 => (c === 1 || c === 2 ? c : 0);

/** Checks a server answer; anything unexpected becomes null so it can't upset the game. */
export function parseState(raw: unknown): NetState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const me = color(r.color);
  const hc = color(r.hostColor);
  if (typeof r.v !== 'number' || typeof r.game !== 'number' || !me || !hc) return null;
  if (!Array.isArray(r.moves) || !r.moves.every((m) => typeof m === 'string' && /^[A-Za-z0-9 @]{1,120}$/.test(m))) return null;
  let setup: NetSetup | null = null;
  if (r.setup && typeof r.setup === 'object') {
    const s = r.setup as Record<string, unknown>;
    if (typeof s.variant !== 'string' || !VARIANTS.includes(s.variant)) return null;
    setup = {
      variant: s.variant as Variant,
      options: s.options && typeof s.options === 'object' ? (s.options as Partial<RuleOptions>) : {},
      vela: color(s.vela),
    };
  }
  let end: GameResult | null = null;
  if (r.end && typeof r.end === 'object') {
    const e = r.end as Record<string, unknown>;
    if ((e.winner === 0 || color(e.winner)) && typeof e.reason === 'string' && REASONS.includes(e.reason)) {
      end = { winner: e.winner as Color | 0, reason: e.reason as GameResult['reason'] };
    }
  }
  return {
    v: r.v,
    game: r.game,
    seat: r.seat === 'host' ? 'host' : 'guest',
    color: me,
    hostColor: hc,
    setup,
    moves: r.moves as string[],
    end,
    offer: color(r.offer),
    guest: r.guest === true,
    online: r.online === true,
  };
}

/** The address in the QR code. */
export function joinUrl(ip: string, port: number, key: string): string {
  return `http://${ip}:${port}/?join=${encodeURIComponent(key)}`;
}

/** The link that opens the installed app on the joining phone. */
export function appLink(t: NetTarget): string {
  const host = t.base.replace(/^https?:\/\//, '');
  return `fanorona://join?h=${encodeURIComponent(host)}&k=${encodeURIComponent(t.key)}`;
}

/**
 * Android's intent link: opens the installed app, or, when it isn't installed, goes on to the
 * same game in the browser (`web=1` stops the page from offering the app again).
 */
export function intentLink(t: NetTarget): string {
  const host = t.base.replace(/^https?:\/\//, '');
  const fallback = `${t.base}/?join=${encodeURIComponent(t.key)}&web=1`;
  return `intent://join?h=${encodeURIComponent(host)}&k=${encodeURIComponent(t.key)}#Intent;scheme=fanorona;package=${PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

/** The game named by an app link (fanorona://join?h=…&k=…), or null. */
export function targetFromAppLink(link: string): NetTarget | null {
  const m = /^fanorona:\/\/join\?(.*)$/.exec(link);
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const h = q.get('h') ?? '';
  const k = q.get('k') ?? '';
  // A local address only: an IP (or a .local name) and a port.
  if (!/^[A-Za-z0-9.-]{1,64}:\d{2,5}$/.test(h) || !/^[A-Za-z0-9]{4,32}$/.test(k)) return null;
  return { base: `http://${h}`, key: k };
}

/** The game named by this page's address (?join=KEY on the host's server), or null. */
export function targetFromPage(loc: { search: string; origin: string; protocol: string }): NetTarget | null {
  const k = new URLSearchParams(loc.search).get('join') ?? '';
  if (!/^[A-Za-z0-9]{4,32}$/.test(k) || loc.protocol !== 'http:') return null;
  return { base: loc.origin, key: k };
}

export class NetError extends Error {
  readonly status: number;
  readonly code: string;
  readonly state: NetState | null;
  constructor(status: number, code: string, state: NetState | null = null) {
    super(code);
    this.status = status;
    this.code = code;
    this.state = state;
  }
}

/** Talks to the game server. Form bodies keep requests "simple", so no CORS preflight. */
export class NetClient {
  readonly target: NetTarget;
  token: string;
  version = -1;
  private stopped = false;
  private poll: AbortController | null = null;
  private readonly fetchFn: typeof fetch;

  constructor(target: NetTarget, token = '', fetchFn: typeof fetch = (...a) => fetch(...a)) {
    this.target = target;
    this.token = token;
    this.fetchFn = fetchFn;
  }

  private async call(method: 'GET' | 'POST', action: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const q = new URLSearchParams({ k: this.target.key, ...(this.token ? { token: this.token } : {}), ...params });
    const url = `${this.target.base}/api/${action}` + (method === 'GET' ? `?${q}` : '');
    const res = await this.fetchFn(url, method === 'GET' ? { cache: 'no-store', signal } : { method: 'POST', body: q, cache: 'no-store', signal });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    if (!res.ok) {
      const code = body && typeof body === 'object' && 'error' in body ? String((body as { error: unknown }).error) : `http-${res.status}`;
      throw new NetError(res.status, code, parseState(body));
    }
    return body;
  }

  private state(raw: unknown): NetState {
    const s = parseState(raw);
    if (!s) throw new NetError(0, 'bad-state');
    this.version = s.v;
    return s;
  }

  /** Takes the guest seat (or keeps this device's seat). */
  async join(): Promise<void> {
    const r = (await this.call('POST', 'join', {})) as { token?: unknown };
    if (typeof r?.token !== 'string') throw new NetError(0, 'bad-join');
    this.token = r.token;
  }

  async fetchState(): Promise<NetState> {
    return this.state(await this.call('GET', 'state', { since: '-1' }));
  }

  move(ply: number, stored: string): Promise<NetState> {
    return this.call('POST', 'move', { ply: String(ply), move: stored }).then((r) => this.state(r));
  }

  setup(s: NetSetup, hostColor: Color, over = false): Promise<NetState> {
    return this.call('POST', 'setup', { setup: JSON.stringify(s), hostColor: String(hostColor), turn: '1', ...(over ? { over: '1' } : {}) }).then((r) => this.state(r));
  }

  end(result: GameResult): Promise<NetState> {
    return this.call('POST', 'end', { end: JSON.stringify({ winner: result.winner, reason: result.reason }) }).then((r) => this.state(r));
  }

  offerDraw(on: boolean): Promise<NetState> {
    return this.call('POST', 'offer', { draw: on ? '1' : '0' }).then((r) => this.state(r));
  }

  freeSeat(): Promise<NetState> {
    return this.call('POST', 'free', {}).then((r) => this.state(r));
  }

  /**
   * Long-polls until stop(): calls onState for every new state, and onLink(true/false) when the
   * server can or can't be reached (then retries every few seconds).
   */
  async run(onState: (s: NetState) => void, onLink: (ok: boolean, e?: unknown) => void): Promise<void> {
    let ok: boolean | null = null;
    while (!this.stopped) {
      this.poll = new AbortController();
      const timer = setTimeout(() => this.poll?.abort(), 35_000);
      try {
        const s = this.state(await this.call('GET', 'state', { since: String(this.version) }, this.poll.signal));
        if (ok !== true) onLink((ok = true));
        onState(s);
      } catch (e) {
        if (this.stopped) break;
        if (ok !== false) onLink((ok = false), e);
        if (e instanceof NetError && e.status === 403) break;
        await new Promise((r) => setTimeout(r, 3000));
      } finally {
        clearTimeout(timer);
      }
    }
  }

  stop(): void {
    this.stopped = true;
    this.poll?.abort();
  }
}
