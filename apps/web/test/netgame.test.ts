import { describe, expect, it } from 'vitest';
import { qrMatrix, qrSvg } from '../src/qr';
import { appLink, intentLink, joinUrl, NetClient, NetError, parseState, targetFromAppLink, targetFromPage } from '../src/netgame';

const STATE = {
  v: 7, game: 1, seat: 'guest', color: 1, hostColor: 2, turn: 1,
  setup: { variant: 'dimy', options: { blockade: 'lose' }, vela: 0 },
  moves: ['c3 2', '@b2'], end: null, offer: 0, guest: true, online: true,
};

describe('QR codes', () => {
  it('picks the smallest version that holds the text', () => {
    expect(qrMatrix('A').length).toBe(21);
    expect(qrMatrix('http://192.168.1.23:8765/?join=ABC234').length).toBe(29);
    expect(qrMatrix('q'.repeat(213)).length).toBe(57);
    expect(() => qrMatrix('q'.repeat(214))).toThrow();
  });

  it('draws the finder patterns and timing lines', () => {
    const m = qrMatrix('http://10.0.0.5:8765/?join=K7M2PQ');
    const n = m.length;
    const finder = (x0: number, y0: number) => {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
        const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        expect(m[y0 + y][x0 + x]).toBe(d !== 2);
      }
    };
    finder(0, 0);
    finder(n - 7, 0);
    finder(0, n - 7);
    for (let i = 8; i < n - 8; i++) {
      expect(m[6][i]).toBe(i % 2 === 0);
      expect(m[i][6]).toBe(i % 2 === 0);
    }
    // The dark module next to the bottom-left finder.
    expect(m[n - 8][8]).toBe(true);
  });

  it('makes an SVG with a quiet zone', () => {
    const svg = qrSvg('hello', 'QR "code"');
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 29 29"/);
    expect(svg).toContain('aria-label="QR &#34;code&#34;"');
  });
});

describe('two-device games: links', () => {
  const target = { base: 'http://192.168.1.23:8765', key: 'ABC234' };

  it('builds the QR address and the app links', () => {
    expect(joinUrl('192.168.1.23', 8765, 'ABC234')).toBe('http://192.168.1.23:8765/?join=ABC234');
    expect(appLink(target)).toBe('fanorona://join?h=192.168.1.23%3A8765&k=ABC234');
    const intent = intentLink(target);
    expect(intent.startsWith('intent://join?h=192.168.1.23%3A8765&k=ABC234#Intent;scheme=fanorona;package=mg.fanorona.app;')).toBe(true);
    expect(decodeURIComponent(intent.match(/S\.browser_fallback_url=([^;]+)/)![1])).toBe('http://192.168.1.23:8765/?join=ABC234&web=1');
  });

  it('reads the app link back, and refuses anything else', () => {
    expect(targetFromAppLink(appLink(target))).toEqual(target);
    expect(targetFromAppLink('fanorona://join?h=evil.example.com/x:80&k=ABC234')).toBeNull();
    expect(targetFromAppLink('fanorona://join?h=192.168.1.23:8765&k=<x>')).toBeNull();
    expect(targetFromAppLink('https://example.com')).toBeNull();
  });

  it('reads the join key from the page address', () => {
    expect(targetFromPage({ search: '?join=ABC234', origin: 'http://192.168.1.23:8765', protocol: 'http:' })).toEqual(target);
    expect(targetFromPage({ search: '?join=ABC234', origin: 'https://heritiana-ankatso.github.io', protocol: 'https:' })).toBeNull();
    expect(targetFromPage({ search: '', origin: 'http://192.168.1.23:8765', protocol: 'http:' })).toBeNull();
  });
});

describe('two-device games: server answers', () => {
  it('accepts a good state', () => {
    const s = parseState(STATE)!;
    expect(s.color).toBe(1);
    expect(s.setup?.variant).toBe('dimy');
    expect(s.moves).toEqual(['c3 2', '@b2']);
  });

  it('drops what does not fit', () => {
    expect(parseState({ ...STATE, moves: ['<img>'] })).toBeNull();
    expect(parseState({ ...STATE, setup: { variant: 'chess' } })).toBeNull();
    expect(parseState({ ...STATE, color: 3 })).toBeNull();
    expect(parseState({ ...STATE, end: { winner: 1, reason: 'magic' } })?.end).toBeNull();
    expect(parseState({ ...STATE, end: { winner: 2, reason: 'resignation' } })?.end).toEqual({ winner: 2, reason: 'resignation' });
  });
});

describe('two-device games: client', () => {
  function fake(answers: [number, unknown][]) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const [status, body] = answers.shift()!;
      return { ok: status < 400, status, json: async () => body } as Response;
    }) as unknown as typeof fetch;
    return { fn, calls };
  }

  it('joins, then sends moves as form posts', async () => {
    const f = fake([[200, { token: 'TOK', seat: 'guest' }], [200, { ...STATE, v: 8 }]]);
    const c = new NetClient({ base: 'http://h:1', key: 'KEY1' }, '', f.fn);
    await c.join();
    expect(c.token).toBe('TOK');
    const s = await c.move(2, 'b2 3A');
    expect(s.v).toBe(8);
    expect(c.version).toBe(8);
    expect(f.calls[1].url).toBe('http://h:1/api/move');
    expect(String(f.calls[1].init!.body)).toBe('k=KEY1&token=TOK&ply=2&move=b2+3A');
  });

  it('reports a refused move with the server state', async () => {
    const f = fake([[409, { ...STATE, v: 9 }]]);
    const c = new NetClient({ base: 'http://h:1', key: 'KEY1' }, 'TOK', f.fn);
    const err = await c.move(1, 'c3 2').catch((e) => e);
    expect(err).toBeInstanceOf(NetError);
    expect(err.status).toBe(409);
    expect(err.state.v).toBe(9);
  });
});
