import { join } from 'node:path';
import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeImage, Tray } from 'electron';
import { IPC, type IconLookup, type SpawnOptions, type UiState } from '@shared/types';
import { CliOps } from './cli/ops';
import { RendererBridge } from './cli/rendererBridge';
import { startCliServer } from './cli/server';
import { CliError } from './cli/targets';
import { cliOnPath, setCliOnPath } from './cli/userPath';
import { IdleMonitor } from './idleMonitor';
import { migrateLegacyData } from './legacyData';
import { pickIcon, pickProjectFolder } from './projectIcon';
import { PtyManager } from './ptyManager';
import { listShells } from './shells';
import { StateStore } from './stateStore';
import { runInstaller, takePendingUpdate, Updater } from './updater';
import { THEME_DEFAULTS } from '@shared/theme';
import { applyWindowColors, createMainWindow } from './window';

const isDev = !app.isPackaged;
const startHidden = process.argv.includes('--hidden');

// State lives in %APPDATA%\lanterm (pinned, so it doesn't follow the product name's casing).
// LANTERM_DATA_DIR lets tests / a second dev copy use a separate state folder.
const dataDirOverride = process.env['LANTERM_DATA_DIR'];
app.setPath('userData', dataDirOverride || join(app.getPath('appData'), 'lanterm'));

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let store: StateStore;

function resource(name: string): string {
  return app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'resources', name);
}

/** Sends to the renderer; false when there is no window to send to. */
function send(channel: string, ...args: unknown[]): boolean {
  if (!win || win.isDestroyed()) return false;
  win.webContents.send(channel, ...args);
  return true;
}

const updater = new Updater((status) => {
  send(IPC.updateStatus, status);
  updateTrayMenu();
});

const ptys = new PtyManager({
  data: (paneId, chunk) => send(IPC.ptyData, paneId, chunk),
  exit: (paneId, code) => send(IPC.ptyExit, paneId, code),
  cwd: (paneId, cwd) => send(IPC.paneCwd, paneId, cwd),
});

// The `latm` CLI (src/main/cli, client in cli/). Created in whenReady (needs the store).
let cliOps: CliOps;

function showWindow(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quit(): void {
  if (quitting) return;
  quitting = true;
  store.flush();
  ptys.killAll();
  app.quit();
}

function splashColors(): { bg: string; fg: string; accent: string } {
  const c = store.get().settings.colors;
  return {
    bg: c.background ?? THEME_DEFAULTS.background,
    fg: c.text ?? THEME_DEFAULTS.text,
    accent: c.accent ?? THEME_DEFAULTS.accent,
  };
}

/** "Restart now": save, stop shells (the renderer asked first if any were busy), then install. */
function installUpdate(): void {
  const pending = updater.pending();
  if (!pending || quitting) return;
  quitting = true;
  store.flush();
  ptys.killAll();
  win?.destroy();
  tray?.destroy();
  // Only returns if the installer didn't run: come back as we were.
  void runInstaller(pending, splashColors()).then(() => {
    app.relaunch();
    app.exit(0);
  });
}

function applyLoginItem(enabled: boolean): void {
  // Only the installed app registers itself; a dev build would register electron.exe.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] });
}

function createTray(): void {
  const icon = nativeImage.createFromPath(resource('tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Lanterm');
  updateTrayMenu();
  tray.on('click', showWindow);
}

function updateTrayMenu(): void {
  if (!tray) return;
  const status = updater.get();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show Lanterm', click: showWindow },
      ...(status.state === 'ready'
        ? [{ label: `Restart to update (${status.version})`, click: installUpdate }]
        : []),
      { type: 'separator' },
      { label: 'Quit', click: quit },
    ]),
  );
}

function createWindow(): void {
  win = createMainWindow({
    bounds: store.get().window,
    colors: store.get().settings.colors,
    isDev,
    icon: resource('icon.png'),
    onBoundsChanged: (b) => store.setWindow(b),
  });
  // Window is shown before any shell spawns: the renderer spawns after it has state.
  win.once('ready-to-show', () => {
    if (!startHidden) win?.show();
  });
  // ✕ hides to the tray; shells keep running. Real quit lives in the tray menu.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
  });
  win.on('session-end', () => store.flush());
  win.on('closed', () => {
    win = null;
  });
}

function registerIpc(): void {
  let lastLoginItem: boolean | null = null;
  let lastAutoUpdate: boolean | null = null;
  const applyAutoUpdate = () => {
    const enabled = store.get().settings.autoUpdate;
    if (enabled === lastAutoUpdate) return;
    lastAutoUpdate = enabled;
    updater.setAutomatic(enabled);
  };
  applyAutoUpdate();
  let lastColors = JSON.stringify(store.get().settings.colors);
  ipcMain.handle(IPC.stateGet, () => store.get());
  ipcMain.on(IPC.stateSave, (_e, ui: UiState) => {
    store.setUi(ui);
    const enabled = store.get().settings.startWithWindows;
    if (enabled !== lastLoginItem) {
      lastLoginItem = enabled;
      applyLoginItem(enabled);
    }
    applyAutoUpdate();
    const colors = store.get().settings.colors;
    const key = JSON.stringify(colors);
    if (key !== lastColors) {
      lastColors = key;
      if (win) applyWindowColors(win, colors);
    }
  });
  ipcMain.handle(IPC.shellsList, () => listShells());
  ipcMain.handle(IPC.ptySpawn, (_e, paneId: string, opts: SpawnOptions) => ptys.spawn(paneId, opts));
  ipcMain.on(IPC.ptyWrite, (_e, paneId: string, data: string) => ptys.write(paneId, data));
  ipcMain.on(IPC.ptyResize, (_e, paneId: string, cols: number, rows: number) => ptys.resize(paneId, cols, rows));
  ipcMain.on(IPC.ptyKill, (_e, paneId: string) => ptys.kill(paneId));
  ipcMain.on(IPC.appQuit, quit);
  ipcMain.handle(IPC.updateGet, () => ({ version: app.getVersion(), status: updater.get() }));
  ipcMain.on(IPC.updateCheck, () => updater.check());
  ipcMain.on(IPC.updateInstall, installUpdate);
  ipcMain.handle(IPC.ptyPasteMode, (_e, paneId: string) => ptys.pasteMode(paneId));
  ipcMain.handle(IPC.ptyBusy, (_e, paneIds: string[]) => paneIds.some((id) => ptys.busy(id)));
  ipcMain.on(IPC.ptyPasteNative, (_e, paneId: string) => ptys.pasteNative(paneId));
  ipcMain.handle(IPC.ptyCommand, (_e, paneId: string) => {
    const info = ptys.info(paneId);
    return info.command ?? info.lastCommand;
  });
  // Pane menu "Restart <command>": same as `latm restart` (failures show as a notice over the pane).
  ipcMain.on(IPC.ptyRerun, (_e, paneId: string) => {
    void cliOps.rerun(paneId).catch((err: unknown) => {
      if (err instanceof CliError) send(IPC.cliRequest, 0, 'notice', { paneId, text: err.message });
    });
  });
  ipcMain.handle(IPC.projectPickIcon, (_e, folders: IconLookup[]) => pickIcon(win, folders));
  ipcMain.handle(IPC.projectPickFolder, () => pickProjectFolder(win));
  ipcMain.handle(IPC.cliPathGet, () => cliOnPath());
  ipcMain.handle(IPC.cliPathSet, (_e, on: boolean) => setCliOnPath(!!on));
  ipcMain.handle(IPC.clipboardRead, () => clipboard.readText());
  ipcMain.on(IPC.clipboardWrite, (_e, text: string) => clipboard.writeText(text));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  // Removing the application menu removes Electron's default accelerators
  // (Ctrl+R reload, Ctrl+Shift+I, Ctrl+W, Ctrl+±/0 zoom, F11...), so those keys reach the shell.
  Menu.setApplicationMenu(null);
  app.setAppUserModelId('dev.lanterm.app');

  void app.whenReady().then(async () => {
    if (!dataDirOverride) migrateLegacyData(app.getPath('appData'), app.getPath('userData'));
    store = new StateStore(app.getPath('userData'));
    // An update downloaded last session installs now, behind a small "Updating…" window.
    // On success the installer closes us and starts the new version; otherwise we start normally.
    const pending = takePendingUpdate();
    if (pending) await runInstaller(pending, splashColors());
    cliOps = new CliOps({
      ptys,
      state: () => store.get(),
      renderer: new RendererBridge(send),
      showWindow,
      version: app.getVersion(),
    });
    startCliServer(cliOps, ptys, () => store.get());
    registerIpc();
    createWindow();
    createTray();
    void listShells(); // warm the WSL distro list
    new IdleMonitor(ptys, () => store.get(), (projectId) => send(IPC.projectSlept, projectId)).start();
    // Have a warm PowerShell ready for the first new pane (after startup work is done).
    ptys.prewarm(store.get().settings.defaultShell, 4000);
  });

  app.on('before-quit', () => {
    quitting = true;
    store?.flush();
    ptys.killAll();
  });
  app.on('window-all-closed', () => {
    // Stay in the tray.
  });
}
