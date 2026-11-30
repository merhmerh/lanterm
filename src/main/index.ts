import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import { IPC, type SpawnOptions } from '@shared/types';
import { PtyManager } from './ptyManager';

const isDev = !app.isPackaged;
let win: BrowserWindow | null = null;

const ptys = new PtyManager({
  data: (paneId, chunk) => win?.webContents.send(IPC.ptyData, paneId, chunk),
  exit: (paneId, code) => win?.webContents.send(IPC.ptyExit, paneId, code),
});

function createWindow(): void {
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    backgroundColor: '#1e1e1e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => win?.show());

  const wc = win.webContents;
  // No zoom: keeps xterm cell metrics stable.
  wc.setVisualZoomLevelLimits(1, 1);
  // Never navigate the app window; open links in the default browser.
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // DevTools only in development (F12).
  wc.on('before-input-event', (e, input) => {
    if (isDev && input.type === 'keyDown' && input.key === 'F12') {
      wc.toggleDevTools();
      e.preventDefault();
    }
  });
  if (!isDev) wc.on('devtools-opened', () => wc.closeDevTools());

  win.on('closed', () => {
    win = null;
    ptys.killAll();
  });

  if (isDev && process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

function registerIpc(): void {
  ipcMain.handle(IPC.ptySpawn, (_e, paneId: string, opts: SpawnOptions) => ptys.spawn(paneId, opts));
  ipcMain.on(IPC.ptyWrite, (_e, paneId: string, data: string) => ptys.write(paneId, data));
  ipcMain.on(IPC.ptyResize, (_e, paneId: string, cols: number, rows: number) => ptys.resize(paneId, cols, rows));
  ipcMain.on(IPC.ptyKill, (_e, paneId: string) => ptys.kill(paneId));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  // Removing the application menu removes Electron's default accelerators
  // (Ctrl+R reload, Ctrl+Shift+I, Ctrl+W, Ctrl+±/0 zoom, F11...), so those keys reach the shell.
  Menu.setApplicationMenu(null);

  void app.whenReady().then(() => {
    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => ptys.killAll());
}
