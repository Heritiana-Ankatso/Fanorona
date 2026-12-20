/** The update dialog, the Settings "Version" row, and the web reload banner. */
import {
  APP_VERSION, applyWeb, autoCheck, confirmStarted, downloadApk, downloadWeb, findUpdate, installApk, installedVersion, isAndroidApp,
  notesHtml, openExternal, planWebUpdate, RELEASES_PAGE, skipVersion, webHasNewBuild, type Update, type WebPlan,
} from './updater';
import { lang, t } from './i18n';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

interface Hooks {
  /** The "Check for updates" preference (Android). */
  auto: () => boolean;
  toast: (msg: string) => void;
}

const MG_MONTHS = ['Janoary', 'Febroary', 'Martsa', 'Aprily', 'Mey', 'Jona', 'Jolay', 'Aogositra', 'Septambra', 'Oktobra', 'Novambra', 'Desambra'];
/** Browsers have no Malagasy month names, so those are spelled out here. */
const dateText = (d: Date) =>
  lang === 'mg'
    ? `${d.getDate()} ${MG_MONTHS[d.getMonth()]} ${d.getFullYear()}`
    : d.toLocaleDateString(lang === 'en' ? undefined : lang, { day: 'numeric', month: 'long', year: 'numeric' });
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

let current = APP_VERSION;
let shown: Update | null = null;
let busy = false;
/** Android sent the person to "allow installs from this app": install when they come back. */
let installOnReturn = false;
/** The partial update planned for `shown` (only the changed files), when the phone can take one. */
let web: WebPlan | null = null;
/** Bumped by each showUpdate, so a late plan for an older dialog is ignored. */
let planSeq = 0;

function setStatus(text: string): void {
  $('#update-status').textContent = text || ' ';
}

function subText(u: Update): string {
  const when = u.date ? dateText(new Date(u.date)) : '';
  return [
    t('You have {v}.', { v: current }),
    when ? t('Released {date}.', { date: when }) : '',
    web
      ? t('Download: {size}, only what changed.', { size: mb(web.downloadBytes ?? 0) })
      : t('Download: {size}.', { size: mb(u.apkSize) }),
  ].filter(Boolean).join(' ');
}

function showUpdate(u: Update): void {
  shown = u;
  web = null;
  const seq = ++planSeq;
  const dlg = $<HTMLDialogElement>('#update-dialog');
  $('#update-head').textContent = t('Fanorona {v} is ready', { v: u.version });
  $('#update-sub').textContent = subText(u);
  // Ask the phone whether only the web files changed; until it answers, the full APK is offered.
  void planWebUpdate(u).then((p) => {
    const go0 = $<HTMLButtonElement>('#btn-update-go');
    // An APK already downloaded for this version is installed as it is.
    if (seq !== planSeq || busy || !p?.possible || go0.dataset.ready === u.version) return;
    web = p;
    $('#update-sub').textContent = subText(u);
    const go = $<HTMLButtonElement>('#btn-update-go');
    if (!go.dataset.ready && !go.dataset.fallback) go.textContent = t('Update');
  });
  $('#update-notes').innerHTML = notesHtml(u.notes);
  $('#update-progress').hidden = true;
  $('#update-help').hidden = true;
  const go = $<HTMLButtonElement>('#btn-update-go');
  go.disabled = false;
  go.textContent = t('Download and install');
  delete go.dataset.fallback;
  delete go.dataset.restart;
  $<HTMLButtonElement>('#btn-update-skip').disabled = false;
  $<HTMLButtonElement>('#btn-update-later').disabled = false;
  dlg.returnValue = '';
  if (!dlg.open) dlg.showModal();
}

function help(text: string): void {
  const p = $('#update-help');
  p.textContent = text;
  p.hidden = false;
}

async function tryInstall(): Promise<void> {
  const go = $<HTMLButtonElement>('#btn-update-go');
  if (await installApk()) {
    installOnReturn = false;
    go.textContent = t('Open the installer again');
    help(t('Android is asking you to confirm the update. Your games and settings are kept.'));
  } else {
    installOnReturn = true;
    go.textContent = t('Install');
    help(t('Allow Fanorona to install updates in the screen that just opened, then come back here.'));
  }
  go.disabled = false;
}

async function downloadAndInstall(): Promise<void> {
  if (!shown || busy) return;
  const u = shown;
  const go = $<HTMLButtonElement>('#btn-update-go');
  if (go.dataset.ready === u.version) {
    await tryInstall().catch(() => failed(u));
    return;
  }
  if (go.dataset.restart === u.version) {
    go.disabled = true;
    await applyWeb().catch(() => webFailed(u));
    return;
  }
  busy = true;
  go.disabled = true;
  $<HTMLButtonElement>('#btn-update-skip').disabled = true;
  $('#update-help').hidden = true;
  $('#update-progress').hidden = false;
  const bar = $<HTMLProgressElement>('#update-bar');
  const pct = $('#update-pct');
  bar.value = 0;
  pct.textContent = t('Starting…');
  const onProgress = (f: number) => {
    if (f < 0) {
      bar.removeAttribute('value');
      pct.textContent = t('Downloading…');
    } else {
      bar.value = f;
      pct.textContent = `${Math.round(f * 100)}%`;
    }
  };
  if (web) {
    try {
      await downloadWeb(onProgress);
      bar.value = 1;
      pct.textContent = t('Downloaded');
      go.dataset.restart = u.version;
      go.textContent = t('Restart now');
      go.disabled = false;
      help(t('The update is ready. Fanorona restarts into the new version. Your games and settings are kept.'));
    } catch {
      webFailed(u);
    } finally {
      busy = false;
      $<HTMLButtonElement>('#btn-update-skip').disabled = false;
    }
    return;
  }
  try {
    await downloadApk(u, onProgress);
    bar.value = 1;
    pct.textContent = t('Downloaded');
    go.dataset.ready = u.version;
    await tryInstall();
  } catch {
    failed(u);
  } finally {
    busy = false;
    $<HTMLButtonElement>('#btn-update-skip').disabled = false;
  }
}

/** The partial update did not work: offer the full APK instead. */
function webFailed(u: Update): void {
  web = null;
  const go = $<HTMLButtonElement>('#btn-update-go');
  delete go.dataset.restart;
  $('#update-progress').hidden = true;
  $('#update-sub').textContent = subText(u);
  go.disabled = false;
  go.textContent = t('Download and install');
  help(navigator.onLine
    ? t('The quick update did not work. You can download the full app instead.')
    : t('You are offline. Try again when you are connected.'));
}

function failed(u: Update): void {
  const go = $<HTMLButtonElement>('#btn-update-go');
  $('#update-progress').hidden = true;
  go.disabled = false;
  go.textContent = t('Open the download page');
  go.dataset.fallback = u.page;
  help(navigator.onLine
    ? t('The download did not work in the app. You can get the APK from the release page in your browser instead.')
    : t('You are offline. Try again when you are connected.'));
}

async function checkNow(hooks: Hooks): Promise<void> {
  const btn = $<HTMLButtonElement>('#btn-check-update');
  if (!navigator.onLine) {
    setStatus(t('You are offline.'));
    return;
  }
  btn.disabled = true;
  setStatus(t('Checking…'));
  try {
    if (isAndroidApp()) {
      const u = await findUpdate(current);
      if (u) {
        setStatus(t('Version {v} is available.', { v: u.version }));
        $<HTMLDialogElement>('#settings-dialog').close();
        showUpdate(u);
      } else setStatus(t('You have the latest version.'));
    } else if (await webHasNewBuild()) {
      setStatus(t('A newer version is out.'));
      $('#reload-banner').hidden = false;
    } else setStatus(t('You have the latest version.'));
  } catch {
    setStatus(t('Could not reach GitHub. Try again later.'));
    hooks.toast(t('Could not check for updates'));
  } finally {
    btn.disabled = false;
  }
}

function anyDialogOpen(): boolean {
  return !!document.querySelector('dialog[open]');
}

export function setupUpdates(hooks: Hooks): void {
  const android = isAndroidApp();
  // This version is on screen: keep it, and let the phone delete older versions' files.
  if (android) void confirmStarted();
  $('#app-version').textContent = current;
  $('#auto-update-row').hidden = !android;
  void installedVersion().then((v) => {
    current = v;
    $('#app-version').textContent = v;
  });

  $('#btn-check-update').addEventListener('click', () => void checkNow(hooks));
  $('#btn-update-go').addEventListener('click', () => {
    const go = $<HTMLButtonElement>('#btn-update-go');
    if (go.dataset.fallback) {
      void openExternal(go.dataset.fallback).catch(() => openExternal(RELEASES_PAGE));
      return;
    }
    void downloadAndInstall();
  });
  const dlg = $<HTMLDialogElement>('#update-dialog');
  dlg.addEventListener('cancel', (e) => busy && e.preventDefault());
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'skip' && shown) {
      skipVersion(shown.version);
      hooks.toast(t('Version {v} skipped. Settings › Check now finds it again.', { v: shown.version }));
    }
    delete $('#btn-update-go').dataset.fallback;
    installOnReturn = false;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (installOnReturn && dlg.open) void tryInstall().catch(() => shown && failed(shown));
    if (!android) void webCheck();
  });

  // Web: offer a reload when the site has a newer build than this page.
  const banner = $('#reload-banner');
  $('#btn-reload').addEventListener('click', () => location.reload());
  $('#btn-reload-close').addEventListener('click', () => (banner.hidden = true));
  let lastWebCheck = 0;
  const webCheck = async () => {
    if (Date.now() - lastWebCheck < 10 * 60 * 1000) return;
    lastWebCheck = Date.now();
    if (await webHasNewBuild()) banner.hidden = false;
  };

  if (android) {
    if (!hooks.auto()) return;
    // Let the game appear first; never interrupt a dialog the person has open.
    setTimeout(async () => {
      const u = await autoCheck();
      if (!u) return;
      if (anyDialogOpen()) hooks.toast(t('Fanorona {v} is available: Settings › Check now', { v: u.version }));
      else showUpdate(u);
    }, 1500);
  } else {
    void webCheck();
  }
}
