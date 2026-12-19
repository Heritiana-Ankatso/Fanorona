#!/usr/bin/env node
/**
 * Web bundle manifest for partial in-app updates on Android.
 *
 * Every build writes dist/web-manifest.json: the SHA-256 and size of each file of the web app,
 * and a "native" fingerprint of everything that ends up as native code in the APK. A phone whose
 * installed APK has the same native fingerprint as a release can take that release's web files
 * alone: it downloads only the files whose hash changed, keeps the others, and drops the files the
 * release no longer has. When the fingerprints differ, the phone downloads the full APK instead.
 *
 * Usage:
 *   node web-bundle.mjs manifest DIST                (what `npm run build` runs, through vite.config.ts)
 *   node web-bundle.mjs stage DIST OUT               (release: OUT/web-manifest.json + OUT/web-<sha256>)
 *
 * Release assets are named by content (web-<sha256>), so a file that two paths share is uploaded once,
 * and GitHub's flat list of release assets needs no folders.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'web-manifest.json';
export const FORMAT = 1;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** A path the phone accepts: relative, forward slashes, no "." or ".." parts, plain characters. */
export function safePath(p) {
  return (
    typeof p === 'string' &&
    p.length > 0 &&
    p.length <= 200 &&
    /^[A-Za-z0-9._\-/]+$/.test(p) &&
    !p.startsWith('/') &&
    p.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, base, out);
    else out.push(relative(base, full).split(sep).join('/'));
  }
  return out;
}

/** { path: { sha256, size } } for every file in dist except the manifest itself. */
export function hashFiles(dist) {
  const files = {};
  for (const p of walk(dist)) {
    if (p === MANIFEST) continue;
    if (!safePath(p)) throw new Error(`File name the app would refuse: ${p}`);
    const buf = readFileSync(join(dist, p));
    files[p] = { sha256: sha256(buf), size: buf.length };
  }
  return files;
}

/**
 * Fingerprint of the native side of the APK: the tracked files of the Android project (not the web
 * assets that `cap sync` copies in), capacitor.config.json, and the versions of the Capacitor packages.
 * Version name and code are not part of it (they come from CI), so a release that only changes web
 * code keeps the same fingerprint. "unknown" (no git) never matches, so such builds get full APKs.
 */
export function nativeFingerprint(webDir) {
  const h = createHash('sha256');
  try {
    const out = execFileSync('git', ['ls-files', '-s', '--', 'android', 'capacitor.config.json'], { cwd: webDir, encoding: 'utf8' });
    const lines = out
      .split('\n')
      .filter((l) => l && !/\tandroid\/app\/src\/main\/assets\//.test(l))
      .map((l) => {
        // "mode blob stage\tpath": keep blob and path. The blob is git's hash of the content in the
        // index; a file changed but not committed would be missed, so use the work tree content.
        const [meta, path] = l.split('\t');
        const file = join(webDir, path);
        const blob = existsSync(file) ? sha256(readFileSync(file)) : meta.split(' ')[1];
        return `${path} ${blob}`;
      })
      .sort();
    if (lines.length === 0) return 'unknown';
    h.update(lines.join('\n'));
  } catch {
    return 'unknown';
  }
  const pkg = JSON.parse(readFileSync(join(webDir, 'package.json'), 'utf8'));
  const deps = Object.keys({ ...pkg.dependencies }).sort();
  for (const d of deps) {
    // Packages with native Android code: Capacitor itself and Capacitor plugins.
    const dir = [join(webDir, 'node_modules', d), join(webDir, '..', '..', 'node_modules', d)].find((x) => existsSync(join(x, 'package.json')));
    if (!dir) continue;
    if (!d.startsWith('@capacitor/') && !existsSync(join(dir, 'android'))) continue;
    h.update(`\n${d}@${JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version}`);
  }
  return h.digest('hex');
}

/** Writes dist/web-manifest.json and returns it. */
export function writeManifest(dist, webDir, { version, build }) {
  const manifest = { format: FORMAT, version, build, native: nativeFingerprint(webDir), files: hashFiles(dist) };
  writeFileSync(join(dist, MANIFEST), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

/** Release assets: OUT/web-manifest.json and one OUT/web-<sha256> per distinct file. */
export function stage(dist, out) {
  const manifest = JSON.parse(readFileSync(join(dist, MANIFEST), 'utf8'));
  // The manifest must describe this dist exactly, or phones would refuse the downloads.
  const now = hashFiles(dist);
  for (const [p, f] of Object.entries(manifest.files)) {
    if (!now[p] || now[p].sha256 !== f.sha256) throw new Error(`${MANIFEST} is out of date for ${p}; build again`);
  }
  for (const p of Object.keys(now)) if (!manifest.files[p]) throw new Error(`${MANIFEST} does not list ${p}; build again`);
  if (manifest.native === 'unknown') throw new Error('No native fingerprint (built without git): phones could not take web-only updates from it');
  mkdirSync(out, { recursive: true });
  const seen = new Set();
  let bytes = 0;
  for (const [p, f] of Object.entries(manifest.files)) {
    if (seen.has(f.sha256)) continue;
    seen.add(f.sha256);
    copyFileSync(join(dist, p), join(out, `web-${f.sha256}`));
    bytes += f.size;
  }
  copyFileSync(join(dist, MANIFEST), join(out, MANIFEST));
  return { files: Object.keys(manifest.files).length, assets: seen.size + 1, bytes };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, a, b] = process.argv.slice(2);
  const webDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  if (cmd === 'manifest' && a) {
    const v = JSON.parse(readFileSync(join(a, 'version.json'), 'utf8'));
    const m = writeManifest(resolve(a), webDir, v);
    console.log(`${MANIFEST}: ${Object.keys(m.files).length} files, native ${m.native.slice(0, 12)}`);
  } else if (cmd === 'stage' && a && b) {
    const r = stage(resolve(a), resolve(b));
    console.log(`Staged ${r.assets} release assets (${r.files} files, ${(r.bytes / 1048576).toFixed(1)} MB) in ${b}`);
  } else {
    console.error('Usage: web-bundle.mjs manifest DIST | stage DIST OUT');
    process.exit(2);
  }
}
