import { describe, expect, it } from 'vitest';
import { compareVersions, newerVersion, notesHtml, parseVersion, pickUpdate, type GhRelease } from '../src/updater';

const dl = 'https://github.com/Heritiana-Ankatso/Fanorona/releases/download/';
const rel = (tag: string, extra: Partial<GhRelease> = {}): GhRelease => ({
  tag_name: tag,
  html_url: `https://github.com/Heritiana-Ankatso/Fanorona/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  body: `## Fanorona ${tag}\n\n- **New.** Things.\n\nInstall: download it.`,
  assets: [{ name: `Fanorona-${tag.slice(1)}.apk`, size: 3_400_000, browser_download_url: `${dl}${tag}/Fanorona-${tag.slice(1)}.apk` }],
  ...extra,
});

describe('versions', () => {
  it('parses and compares', () => {
    expect(parseVersion('v0.3.1')).toEqual([0, 3, 1]);
    expect(parseVersion('engine-v0.5.0')).toBeNull();
    expect(compareVersions('0.4.0', '0.3.1')).toBeGreaterThan(0);
    expect(compareVersions('0.3.10', '0.3.9')).toBeGreaterThan(0);
    expect(compareVersions('0.3.1', '0.3.1')).toBe(0);
    expect(compareVersions('0.3.1', '0.0.57-dev')).toBeGreaterThan(0);
  });
});

describe('pickUpdate', () => {
  const list = [
    rel('engine-v0.6.0'),
    rel('v0.5.0', { draft: true }),
    rel('v0.4.1', { assets: [] }), // APK not attached yet
    rel('v0.4.0'),
    rel('v0.3.1'),
  ];
  it('finds the newest app release with an APK', () => {
    const u = pickUpdate(list, '0.3.1');
    expect(u?.version).toBe('0.4.0');
    expect(u?.apkUrl).toBe(`${dl}v0.4.0/Fanorona-0.4.0.apk`);
  });
  it('returns null when up to date', () => {
    expect(pickUpdate(list, '0.4.0')).toBeNull();
    expect(pickUpdate(list, '1.0.0')).toBeNull();
  });
  it('offers a release to development builds', () => {
    expect(pickUpdate(list, '0.0.88-dev')?.version).toBe('0.4.0');
  });
  it('finds the release\'s web manifest for partial updates, only on GitHub', () => {
    const web = (url: string) => rel('v0.7.0', {
      assets: [...rel('v0.7.0').assets, { name: 'web-manifest.json', size: 3000, browser_download_url: url }],
    });
    expect(pickUpdate([web(`${dl}v0.7.0/web-manifest.json`)], '0.6.1')?.webManifestUrl).toBe(`${dl}v0.7.0/web-manifest.json`);
    expect(pickUpdate([web('https://example.com/web-manifest.json')], '0.6.1')?.webManifestUrl).toBeUndefined();
    expect(pickUpdate(list, '0.3.1')?.webManifestUrl).toBeUndefined();
  });
  it('counts a web update on top of the APK as the installed version', () => {
    expect(newerVersion('0.6.1', '0.7.0')).toBe('0.7.0');
    expect(newerVersion('0.7.0', '')).toBe('0.7.0');
    expect(newerVersion('0.0.88-dev', '0.7.0')).toBe('0.7.0');
    expect(newerVersion('0.8.0', '0.7.0')).toBe('0.8.0');
  });
  it('ignores APKs hosted elsewhere', () => {
    const evil = rel('v9.0.0', { assets: [{ name: 'x.apk', size: 1, browser_download_url: 'https://example.com/x.apk' }] });
    expect(pickUpdate([evil], '0.3.1')).toBeNull();
  });
});

describe('notesHtml', () => {
  it('renders lists, bold and code, without the heading and install line, and escapes HTML', () => {
    const html = notesHtml('## Fanorona 0.4.0\n\n- **Updates.** In the app.\n- Use `Settings` <script>\n\nMore.\n\nInstall: download `x.apk`.');
    expect(html).toBe('<ul><li><b>Updates.</b> In the app.</li><li>Use <code>Settings</code> &#60;script&#62;</li></ul><p>More.</p>');
  });
});
