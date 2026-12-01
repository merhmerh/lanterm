// Auto-update from GitHub Releases (electron-updater reads latest.yml from the newest release).
//
// Flow: check (Settings button, or every 6 h when "Download updates automatically" is on) →
// download in the background → remember the installer in update-pending.json → on the next launch
// (or "Restart now") show a small "Updating…" window and run the installer silently; it closes
// Lanterm, replaces the files and starts the new version. Installed builds only.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import type { AppUpdater } from 'electron-updater';
import type { UpdateStatus } from '@shared/types';

const FIRST_CHECK_MS = 15_000; // after startup work, so it never competes with the first shells
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** If the installer hasn't closed us by then, it failed: start normally instead. */
const INSTALL_TIMEOUT_MS = 30_000;

export interface PendingUpdate {
  version: string;
  file: string;
  /** Set right before the installer runs; still set on the next launch = the install failed. */
  attempted?: boolean;
}

const pendingPath = () => join(app.getPath('userData'), 'update-pending.json');

/** Installed builds only. A LANTERM_DATA_DIR copy (e2e, second instance) opts in with LANTERM_UPDATES=1. */
export const updatesSupported = () =>
  app.isPackaged && (!process.env['LANTERM_DATA_DIR'] || process.env['LANTERM_UPDATES'] === '1');

function readPending(): PendingUpdate | null {
  try {
    const p = JSON.parse(readFileSync(pendingPath(), 'utf8')) as Partial<PendingUpdate>;
    return typeof p.version === 'string' && typeof p.file === 'string' ? (p as PendingUpdate) : null;
  } catch {
    return null;
  }
}

function writePending(p: PendingUpdate): void {
  try {
    writeFileSync(pendingPath(), JSON.stringify(p));
  } catch {
    // Not fatal: the update is simply found again by the next check.
  }
}

function clearPending(): void {
  rmSync(pendingPath(), { force: true });
}

/** A downloaded update that should be installed now, at launch. Clears stale/failed markers. */
export function takePendingUpdate(): PendingUpdate | null {
  if (!updatesSupported()) return null;
  const p = readPending();
  if (!p) return null;
  if (p.version === app.getVersion() || p.attempted || !existsSync(p.file)) {
    clearPending(); // installed, failed last time (don't retry on every launch), or file gone
    return null;
  }
  return p;
}

/**
 * Show the "Updating…" window and run the installer. Resolves only if the install didn't happen
 * (the installer closes this process on success), so the caller can start normally.
 */
export function runInstaller(p: PendingUpdate, colors: { bg: string; fg: string; accent: string }): Promise<void> {
  writePending({ ...p, attempted: true });
  return new Promise((resolve) => {
    let done = false;
    const splash = new BrowserWindow({
      width: 340,
      height: 116,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      skipTaskbar: false,
      alwaysOnTop: true,
      show: false,
      title: 'Updating Lanterm',
      backgroundColor: colors.bg,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!splash.isDestroyed()) splash.destroy();
      clearPending();
      resolve();
    };
    // Closed by the installer (taskkill) = the update is going ahead.
    splash.on('close', () => {
      if (!done) app.exit(0);
    });
    const timer = setTimeout(finish, INSTALL_TIMEOUT_MS);
    splash.once('ready-to-show', () => {
      splash.show();
      // Same switches electron-updater's quitAndInstall(true, true) uses: silent, relaunch after.
      const child = spawn(p.file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
      child.once('error', finish);
      child.unref();
    });
    void splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(splashHtml(p.version, colors)));
  });
}

function splashHtml(version: string, c: { bg: string; fg: string; accent: string }): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Updating Lanterm</title><style>
html,body{margin:0;height:100%;background:${c.bg};color:${c.fg};font:13px 'Segoe UI',system-ui,sans-serif;-webkit-app-region:drag;user-select:none;cursor:default}
body{display:flex;flex-direction:column;justify-content:center;gap:10px;padding:0 22px;box-sizing:border-box;border:1px solid color-mix(in srgb,${c.fg} 18%,transparent)}
b{font-weight:600}.sub{opacity:.65;font-size:12px}
.bar{height:3px;border-radius:2px;background:color-mix(in srgb,${c.fg} 14%,transparent);overflow:hidden;position:relative}
.bar i{position:absolute;inset:0 auto 0 0;width:35%;background:${c.accent};border-radius:2px;animation:s 1.1s ease-in-out infinite}
@keyframes s{0%{left:-35%}100%{left:100%}}
</style></head><body><div><b>Updating Lanterm to ${version.replace(/[^\w.+-]/g, '')}</b></div>
<div class="bar"><i></i></div><div class="sub">Your projects reopen automatically in a few seconds.</div></body></html>`;
}

export class Updater {
  private status: UpdateStatus;
  private timers: NodeJS.Timeout[] = [];
  private updater: Promise<AppUpdater> | null = null;

  constructor(private readonly onStatus: (s: UpdateStatus) => void) {
    this.status = updatesSupported() ? { state: 'idle' } : { state: 'unsupported' };
  }

  get(): UpdateStatus {
    return this.status;
  }

  /** Turn the background schedule on/off (Settings → Download updates automatically). */
  setAutomatic(enabled: boolean): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (!enabled || this.status.state === 'unsupported') return;
    this.timers.push(setTimeout(() => this.check(), FIRST_CHECK_MS));
    this.timers.push(setInterval(() => this.check(), CHECK_EVERY_MS));
  }

  /** Check now; a newer version downloads in the background. */
  check(): void {
    const s = this.status.state;
    if (s === 'unsupported' || s === 'checking' || s === 'downloading' || s === 'ready') return;
    this.set({ state: 'checking' });
    void this.load()
      .then((u) => u.checkForUpdates())
      .catch((e: unknown) => this.set({ state: 'error', message: shortError(e) }));
  }

  /** The downloaded update, if one is waiting to be installed. */
  pending(): PendingUpdate | null {
    return this.status.state === 'ready' ? readPending() : null;
  }

  /** electron-updater is loaded on first use so it costs nothing at startup. */
  private load(): Promise<AppUpdater> {
    // require, not import(): the main bundle is CJS, and Node's ESM interop can't see
    // electron-updater's getter-defined `autoUpdater` export.
    this.updater ??= Promise.resolve().then(() => {
      const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
      autoUpdater.autoDownload = true;
      // We install on the next launch (with a visible window), not silently on quit.
      autoUpdater.autoInstallOnAppQuit = false;
      autoUpdater.logger = null;
      autoUpdater.on('update-not-available', () => this.set({ state: 'none', checkedAt: Date.now() }));
      autoUpdater.on('update-available', (i) => this.set({ state: 'downloading', version: i.version, percent: 0 }));
      autoUpdater.on('download-progress', (p) => {
        if (this.status.state === 'downloading') this.set({ ...this.status, percent: Math.round(p.percent) });
      });
      autoUpdater.on('update-downloaded', (e) => {
        writePending({ version: e.version, file: e.downloadedFile });
        this.set({ state: 'ready', version: e.version });
      });
      autoUpdater.on('error', (e) => this.set({ state: 'error', message: shortError(e) }));
      return autoUpdater;
    });
    return this.updater;
  }

  private set(s: UpdateStatus): void {
    this.status = s;
    this.onStatus(s);
  }
}

function shortError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|net::ERR_/i.test(msg)) return "Couldn't reach GitHub. Check your connection.";
  if (/\b404\b|No published versions/i.test(msg)) return 'No releases published yet.';
  return msg.split('\n')[0]!.slice(0, 160);
}
