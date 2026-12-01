import { join } from 'node:path';
import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeImage, Tray } from 'electron';
import { IPC, type SpawnOptions, type UiState } from '@shared/types';
import { IdleMonitor } from './idleMonitor';
import { migrateLegacyData } from './legacyData';
import { PtyManager } from './ptyManager';
import { listShells } from './shells';
import { StateStore } from './stateStore';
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

function send(channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

const ptys = new PtyManager({
  data: (paneId, chunk) => send(IPC.ptyData, paneId, chunk),
  exit: (paneId, code) => send(IPC.ptyExit, paneId, code),
  cwd: (paneId, cwd) => send(IPC.paneCwd, paneId, cwd),
});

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

function applyLoginItem(enabled: boolean): void {
  // Only the installed app registers itself; a dev build would register electron.exe.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: enabled, args: ['--hidden'] });
}

function createTray(): void {
  const icon = nativeImage.createFromPath(resource('tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Lanterm');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show Lanterm', click: showWindow },
      { type: 'separator' },
      { label: 'Quit', click: quit },
    ]),
  );
  tray.on('click', showWindow);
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
  let lastColors = JSON.stringify(store.get().settings.colors);
  ipcMain.handle(IPC.stateGet, () => store.get());
  ipcMain.on(IPC.stateSave, (_e, ui: UiState) => {
    store.setUi(ui);
    const enabled = store.get().settings.startWithWindows;
    if (enabled !== lastLoginItem) {
      lastLoginItem = enabled;
      applyLoginItem(enabled);
    }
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
  ipcMain.handle(IPC.ptyPasteMode, (_e, paneId: string) => ptys.pasteMode(paneId));
  ipcMain.handle(IPC.ptyBusy, (_e, paneIds: string[]) => paneIds.some((id) => ptys.busy(id)));
  ipcMain.on(IPC.ptyPasteNative, (_e, paneId: string) => ptys.pasteNative(paneId));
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

  void app.whenReady().then(() => {
    if (!dataDirOverride) migrateLegacyData(app.getPath('appData'), app.getPath('userData'));
    store = new StateStore(app.getPath('userData'));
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
