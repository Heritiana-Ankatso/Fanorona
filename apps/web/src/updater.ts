/**
 * Updates.
 *
 * Android: the APK is installed by hand (not from a store), so the app looks for a newer GitHub
 * release itself: at start (at most once a day, only online, can be turned off) and from Settings.
 * With the person's consent it downloads the release's signed APK and opens the system installer.
 *
 * Partial updates: when the release changes only web code (its web-manifest.json has the same native
 * fingerprint as the installed APK), the app downloads just the files that changed, keeps the others,
 * drops the ones the release no longer has, and restarts into the new version. A full APK is needed
 * only when native code changed (or the installed APK predates partial updates).
 *
 * Web: the page compares its build id with dist/version.json and offers to reload when they differ.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

const RELEASES_API = 'https://api.github.com/repos/Heritiana-Ankatso/Fanorona/releases?per_page=20';
export const RELEASES_PAGE = 'https://github.com/Heritiana-Ankatso/Fanorona/releases';
const ASSET_PREFIX = 'https://github.com/Heritiana-Ankatso/Fanorona/releases/download/';

// ---------------------------------------------------------------- pure helpers (tested)

/** "v1.2.3" or "1.2.3-dev" -> [1, 2, 3]; null when it is not a version. */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Positive when a is newer than b. Development builds ("0.0.57-dev") are older than any release. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a) ?? [0, 0, 0];
  const y = parseVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export interface GhAsset { name: string; size: number; browser_download_url: string }
export interface GhRelease {
  tag_name: string;
  name?: string | null;
  body?: string | null;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  published_at?: string | null;
  assets: GhAsset[];
}

export interface Update {
  version: string;
  title: string;
  notes: string;
  page: string;
  apkUrl: string;
  apkSize: number;
  /** The release's web-manifest.json, for a partial update (releases from 0.7.0 on). */
  webManifestUrl?: string;
  date?: string;
}

/**
 * The newest app release (tag vX.Y.Z with an .apk, not a draft or pre-release) that is newer than
 * `current`, or null. Engine releases (engine-v...) and releases still waiting for their APK are skipped.
 */
export function pickUpdate(releases: GhRelease[], current: string): Update | null {
  let best: Update | null = null;
  for (const r of releases) {
    if (r.draft || r.prerelease || !/^v\d+\.\d+\.\d+$/.test(r.tag_name)) continue;
    const apk = r.assets.find((a) => a.name.endsWith('.apk') && a.browser_download_url.startsWith(ASSET_PREFIX));
    if (!apk) continue;
    const web = r.assets.find((a) => a.name === 'web-manifest.json' && a.browser_download_url.startsWith(ASSET_PREFIX));
    const version = r.tag_name.slice(1);
    if (compareVersions(version, current) <= 0) continue;
    if (best && compareVersions(version, best.version) <= 0) continue;
    best = {
      version,
      title: r.name || `Fanorona ${version}`,
      notes: r.body ?? '',
      page: r.html_url,
      apkUrl: apk.browser_download_url,
      apkSize: apk.size,
      webManifestUrl: web?.browser_download_url,
      date: r.published_at ?? undefined,
    };
  }
  return best;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const inline = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');

/**
 * Release notes (the small Markdown used in our releases) as safe HTML: bullet lists, paragraphs,
 * bold and code. The "## Fanorona x.y.z" heading and the "Install:" line are left out, since the
 * dialog already says both.
 */
export function notesHtml(md: string): string {
  const out: string[] = [];
  let list = false;
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line) || /^install:/i.test(line)) continue;
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (item) {
      if (!list) out.push('<ul>');
      list = true;
      out.push(`<li>${inline(item[1])}</li>`);
      continue;
    }
    if (list) out.push('</ul>');
    list = false;
    if (line) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

// ---------------------------------------------------------------- Android

/** What a partial update would take (the phone compares the release's file list with its own). */
export interface WebPlan {
  possible: boolean;
  /** ok | native (needs the full APK) | old-apk | failed-before | same */
  reason: string;
  version: string;
  downloadBytes?: number;
  downloadFiles?: number;
  keptFiles?: number;
  removedFiles?: number;
  totalBytes?: number;
}

interface UpdaterPlugin {
  info(): Promise<{ versionName: string; versionCode: number; canInstall: boolean; native?: string; webVersion?: string }>;
  webPlan(o: { url: string }): Promise<WebPlan>;
  webDownload(): Promise<{ bytes: number }>;
  webApply(): Promise<void>;
  webReady(): Promise<{ removed: number }>;
  download(o: { url: string }): Promise<{ bytes: number }>;
  install(): Promise<{ needsPermission: boolean }>;
  openUrl(o: { url: string }): Promise<void>;
  addListener(ev: 'progress', fn: (e: { done: number; total: number }) => void): Promise<PluginListenerHandle>;
}

const Updater = registerPlugin<UpdaterPlugin>('Updater');

/** True inside the Android app, where updates come from GitHub releases. */
export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('Updater');

/** The newer of two version names (an empty or unparsable one loses). */
export function newerVersion(a: string, b: string): string {
  if (!parseVersion(a)) return b || a;
  if (!parseVersion(b)) return a;
  return compareVersions(a, b) >= 0 ? a : b;
}

/**
 * The installed version (Android): the APK's, or the web update's when one runs on top of it.
 * On the web, the build's version.
 */
export async function installedVersion(): Promise<string> {
  if (!isAndroidApp()) return APP_VERSION;
  try {
    const i = await Updater.info();
    return newerVersion(i.versionName || APP_VERSION, i.webVersion ?? '');
  } catch {
    return APP_VERSION;
  }
}

/** Asks the phone what a partial update to `u` would take; null when the release has none or it can't be read. */
export async function planWebUpdate(u: Update): Promise<WebPlan | null> {
  if (!isAndroidApp() || !u.webManifestUrl) return null;
  try {
    return await Updater.webPlan({ url: u.webManifestUrl });
  } catch {
    return null;
  }
}

/** Downloads the changed files of the last planned update, reporting progress from 0 to 1. */
export async function downloadWeb(onProgress: (f: number) => void): Promise<void> {
  const h = await Updater.addListener('progress', (e) => onProgress(e.total > 0 ? Math.min(1, e.done / e.total) : -1));
  try {
    await Updater.webDownload();
  } finally {
    await h.remove();
  }
}

/** Restarts the app into the downloaded version (the page reloads; the game is saved in storage). */
export async function applyWeb(): Promise<void> {
  await Updater.webApply();
}

/**
 * Tells the phone this version started, so it keeps it (a version that never says so is dropped at
 * the next launch) and deletes older versions' files. Call once the app is on screen.
 */
export async function confirmStarted(): Promise<void> {
  if (!isAndroidApp()) return;
  try {
    await Updater.webReady();
  } catch {
    /* an APK from before partial updates */
  }
}

/** Asks GitHub for a newer release. Throws when offline or GitHub can't be reached. */
export async function findUpdate(current: string, signal?: AbortSignal): Promise<Update | null> {
  const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return pickUpdate((await res.json()) as GhRelease[], current);
}

/** Downloads the APK, reporting progress from 0 to 1 (or -1 when the size is unknown). */
export async function downloadApk(u: Update, onProgress: (f: number) => void): Promise<void> {
  const h = await Updater.addListener('progress', (e) => onProgress(e.total > 0 ? e.done / e.total : -1));
  try {
    await Updater.download({ url: u.apkUrl });
  } finally {
    await h.remove();
  }
}

/** Opens the system installer; false when Android first sent the person to allow installs. */
export async function installApk(): Promise<boolean> {
  return !(await Updater.install()).needsPermission;
}

export async function openExternal(url: string): Promise<void> {
  if (isAndroidApp()) await Updater.openUrl({ url });
  else window.open(url, '_blank', 'noopener');
}

// ---------------------------------------------------------------- when to check

const STATE_KEY = 'fanorona.updates.v1';
interface UpdateState { lastCheck: number; skipped?: string }
const DAY = 24 * 3600 * 1000;

function loadState(): UpdateState {
  try {
    return { lastCheck: 0, ...(JSON.parse(localStorage.getItem(STATE_KEY) || '{}') as Partial<UpdateState>) };
  } catch {
    return { lastCheck: 0 };
  }
}
function saveState(s: UpdateState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/** The automatic check: once a day, online only, and quiet about a version the person skipped. */
export async function autoCheck(now = Date.now()): Promise<Update | null> {
  if (!isAndroidApp() || !navigator.onLine) return null;
  const st = loadState();
  if (now - st.lastCheck < DAY) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const u = await findUpdate(await installedVersion(), ctl.signal);
    saveState({ ...st, lastCheck: now });
    return u && u.version !== st.skipped ? u : null;
  } catch {
    return null; // offline or GitHub unreachable: try again next start
  } finally {
    clearTimeout(timer);
  }
}

export function skipVersion(v: string): void {
  saveState({ ...loadState(), skipped: v });
}

// ---------------------------------------------------------------- web (PWA)

/** Resolves true when the server has a newer build than the page that is running. */
export async function webHasNewBuild(): Promise<boolean> {
  if (Capacitor.isNativePlatform() || BUILD_ID === 'dev' || !navigator.onLine) return false;
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const v = (await res.json()) as { build?: string };
    return !!v.build && v.build !== BUILD_ID;
  } catch {
    return false;
  }
}
