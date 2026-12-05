/** The update dialog, the Settings "Version" row, and the web reload banner. */
import {
  APP_VERSION, autoCheck, downloadApk, findUpdate, installApk, installedVersion, isAndroidApp, notesHtml, openExternal,
  RELEASES_PAGE, skipVersion, webHasNewBuild, type Update,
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

function setStatus(text: string): void {
  $('#update-status').textContent = text || ' ';
}

function showUpdate(u: Update): void {
  shown = u;
  const dlg = $<HTMLDialogElement>('#update-dialog');
  $('#update-head').textContent = t('Fanorona {v} is ready', { v: u.version });
  const when = u.date ? dateText(new Date(u.date)) : '';
  $('#update-sub').textContent = [
    t('You have {v}.', { v: current }),
    when ? t('Released {date}.', { date: when }) : '',
    t('Download: {size}.', { size: mb(u.apkSize) }),
  ].filter(Boolean).join(' ');
  $('#update-notes').innerHTML = notesHtml(u.notes);
  $('#update-progress').hidden = true;
  $('#update-help').hidden = true;
  const go = $<HTMLButtonElement>('#btn-update-go');
  go.disabled = false;
  go.textContent = t('Download and install');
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
  busy = true;
  go.disabled = true;
  $<HTMLButtonElement>('#btn-update-skip').disabled = true;
  $('#update-help').hidden = true;
  $('#update-progress').hidden = false;
  const bar = $<HTMLProgressElement>('#update-bar');
  const pct = $('#update-pct');
  bar.value = 0;
  pct.textContent = t('Starting…');
  try {
    await downloadApk(u, (f) => {
      if (f < 0) {
        bar.removeAttribute('value');
        pct.textContent = t('Downloading…');
      } else {
        bar.value = f;
        pct.textContent = `${Math.round(f * 100)}%`;
      }
    });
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
