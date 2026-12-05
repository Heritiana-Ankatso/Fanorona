/** The update dialog, the Settings "Version" row, and the web reload banner. */
import {
  APP_VERSION, autoCheck, downloadApk, findUpdate, installApk, installedVersion, isAndroidApp, notesHtml, openExternal,
  RELEASES_PAGE, skipVersion, webHasNewBuild, type Update,
} from './updater';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

interface Hooks {
  /** The "Check for updates" preference (Android). */
  auto: () => boolean;
  toast: (msg: string) => void;
}

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

let current = APP_VERSION;
let shown: Update | null = null;
let busy = false;
/** Android sent the person to "allow installs from this app": install when they come back. */
let installOnReturn = false;

function setStatus(text: string): void {
  $('#update-status').textContent = text || ' ';
}

function showUpdate(u: Update): void {
  shown = u;
  const dlg = $<HTMLDialogElement>('#update-dialog');
  $('#update-head').textContent = `Fanorona ${u.version} is ready`;
  const when = u.date ? new Date(u.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  $('#update-sub').textContent = `You have ${current}.${when ? ` Released ${when}.` : ''} Download: ${mb(u.apkSize)}.`;
  $('#update-notes').innerHTML = notesHtml(u.notes);
  $('#update-progress').hidden = true;
  $('#update-help').hidden = true;
  const go = $<HTMLButtonElement>('#btn-update-go');
  go.disabled = false;
  go.textContent = 'Download and install';
  delete go.dataset.fallback;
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
    go.textContent = 'Open the installer again';
    help('Android is asking you to confirm the update. Your games and settings are kept.');
  } else {
    installOnReturn = true;
    go.textContent = 'Install';
    help('Allow Fanorona to install updates in the screen that just opened, then come back here.');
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
  busy = true;
  go.disabled = true;
  $<HTMLButtonElement>('#btn-update-skip').disabled = true;
  $('#update-help').hidden = true;
  $('#update-progress').hidden = false;
  const bar = $<HTMLProgressElement>('#update-bar');
  const pct = $('#update-pct');
  bar.value = 0;
  pct.textContent = 'Starting…';
  try {
    await downloadApk(u, (f) => {
      if (f < 0) {
        bar.removeAttribute('value');
        pct.textContent = 'Downloading…';
      } else {
        bar.value = f;
        pct.textContent = `${Math.round(f * 100)}%`;
      }
    });
    bar.value = 1;
    pct.textContent = 'Downloaded';
    go.dataset.ready = u.version;
    await tryInstall();
  } catch {
    failed(u);
  } finally {
    busy = false;
    $<HTMLButtonElement>('#btn-update-skip').disabled = false;
  }
}

function failed(u: Update): void {
  const go = $<HTMLButtonElement>('#btn-update-go');
  $('#update-progress').hidden = true;
  go.disabled = false;
  go.textContent = 'Open the download page';
  go.dataset.fallback = u.page;
  help(navigator.onLine
    ? 'The download did not work in the app. You can get the APK from the release page in your browser instead.'
    : 'You are offline. Try again when you are connected.');
}

async function checkNow(hooks: Hooks): Promise<void> {
  const btn = $<HTMLButtonElement>('#btn-check-update');
  if (!navigator.onLine) {
    setStatus('You are offline.');
    return;
  }
  btn.disabled = true;
  setStatus('Checking…');
  try {
    if (isAndroidApp()) {
      const u = await findUpdate(current);
      if (u) {
        setStatus(`Version ${u.version} is available.`);
        $<HTMLDialogElement>('#settings-dialog').close();
        showUpdate(u);
      } else setStatus('You have the latest version.');
    } else if (await webHasNewBuild()) {
      setStatus('A newer version is out.');
      $('#reload-banner').hidden = false;
    } else setStatus('You have the latest version.');
  } catch {
    setStatus('Could not reach GitHub. Try again later.');
    hooks.toast('Could not check for updates');
  } finally {
    btn.disabled = false;
  }
}

function anyDialogOpen(): boolean {
  return !!document.querySelector('dialog[open]');
}

export function setupUpdates(hooks: Hooks): void {
  const android = isAndroidApp();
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
      hooks.toast(`Version ${shown.version} skipped. Settings › Check now finds it again.`);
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
      if (anyDialogOpen()) hooks.toast(`Fanorona ${u.version} is available: Settings › Check now`);
      else showUpdate(u);
    }, 1500);
  } else {
    void webCheck();
  }
}
