import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hashFiles, nativeFingerprint, safePath, stage, writeManifest } from '../scripts/web-bundle.mjs';

function dist(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'dist-'));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(join(d, p, '..'), { recursive: true });
    writeFileSync(join(d, p), c);
  }
  return d;
}
const webDir = resolve(__dirname, '..');

describe('web bundle manifest', () => {
  it('accepts the paths the phone accepts', () => {
    expect(safePath('assets/main-C-pm8PCE.js')).toBe(true);
    expect(safePath('../x')).toBe(false);
    expect(safePath('a//b')).toBe(false);
    expect(safePath('/abs')).toBe(false);
    expect(safePath('a b')).toBe(false);
  });

  it('hashes every file and stages one asset per distinct content', () => {
    const d = dist({ 'index.html': 'page', 'assets/a.js': 'code', 'assets/b.js': 'code', 'version.json': '{}' });
    const m = writeManifest(d, webDir, { version: '0.7.0', build: 'x' });
    expect(Object.keys(m.files).sort()).toEqual(['assets/a.js', 'assets/b.js', 'index.html', 'version.json']);
    expect(m.files['assets/a.js'].sha256).toBe(m.files['assets/b.js'].sha256);
    expect(m.files['index.html'].size).toBe(4);
    expect(m.native).toMatch(/^[0-9a-f]{64}$/);
    const out = mkdtempSync(join(tmpdir(), 'rel-'));
    const r = stage(d, out);
    expect(r.assets).toBe(4); // 3 distinct contents + the manifest
    const names = readdirSync(out).sort();
    expect(names).toContain('web-manifest.json');
    expect(names).toContain(`web-${m.files['index.html'].sha256}`);
    expect(readFileSync(join(out, `web-${m.files['assets/a.js'].sha256}`), 'utf8')).toBe('code');
  });

  it('refuses to stage a dist that changed after its manifest', () => {
    const d = dist({ 'index.html': 'page' });
    writeManifest(d, webDir, { version: '0.7.0', build: 'x' });
    writeFileSync(join(d, 'index.html'), 'other page');
    expect(() => stage(d, mkdtempSync(join(tmpdir(), 'rel-')))).toThrow(/out of date/);
    writeFileSync(join(d, 'index.html'), 'page');
    writeFileSync(join(d, 'new.js'), 'x');
    expect(() => stage(d, mkdtempSync(join(tmpdir(), 'rel-')))).toThrow(/does not list/);
  });

  it('leaves the manifest out of its own list', () => {
    const d = dist({ 'index.html': 'page', 'web-manifest.json': 'old' });
    expect(Object.keys(hashFiles(d))).toEqual(['index.html']);
  });

  it('gives the same native fingerprint to two builds of the same sources', () => {
    expect(nativeFingerprint(webDir)).toBe(nativeFingerprint(webDir));
  });
});
