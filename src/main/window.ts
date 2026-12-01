import { BrowserWindow, screen, shell, type Rectangle } from 'electron';
import { join } from 'node:path';
import type { WindowBounds } from '@shared/types';
import { THEME_DEFAULTS, titleBarColors, type ThemeColors } from '@shared/theme';

/** Must match --titlebar-h in the renderer's app.css. */
const TITLEBAR_HEIGHT = 34;

function visibleOnSomeDisplay(b: Rectangle): boolean {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    const ix = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return ix >= 100 && iy >= 50;
  });
}

export interface WindowOptions {
  bounds: WindowBounds;
  colors: ThemeColors;
  isDev: boolean;
  icon: string;
  onBoundsChanged(b: WindowBounds): void;
}

export function createMainWindow(opts: WindowOptions): BrowserWindow {
  const { bounds, isDev } = opts;
  const pos =
    bounds.x !== undefined && bounds.y !== undefined && visibleOnSomeDisplay({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
      ? { x: bounds.x, y: bounds.y }
      : {};

  const win = new BrowserWindow({
    ...pos,
    width: bounds.width,
    height: bounds.height,
    minWidth: 480,
    minHeight: 320,
    show: false,
    title: 'Lanterm',
    icon: opts.icon,
    backgroundColor: opts.colors.background ?? THEME_DEFAULTS.background,
    autoHideMenuBar: true,
    // Frameless: the app draws its own top row (sidebar header + pane headers act as the title
    // bar); Windows keeps the native min/max/close buttons (incl. snap layouts) as an overlay.
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...titleBarColors(opts.colors), height: TITLEBAR_HEIGHT },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  if (bounds.maximized) win.maximize();

  const wc = win.webContents;
  void wc.setVisualZoomLevelLimits(1, 1).catch(() => {});
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    // DevTools only in development.
    if (isDev && input.key === 'F12') {
      wc.toggleDevTools();
      e.preventDefault();
    }
  });
  if (!isDev) wc.on('devtools-opened', () => wc.closeDevTools());

  let t: NodeJS.Timeout | null = null;
  const report = () => {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized()) return;
      const maximized = win.isMaximized();
      const b = maximized ? win.getNormalBounds() : win.getBounds();
      opts.onBoundsChanged({ x: b.x, y: b.y, width: b.width, height: b.height, maximized });
    }, 300);
  };
  for (const ev of ['move', 'resize', 'maximize', 'unmaximize'] as const) win.on(ev as 'move', report);

  if (isDev && process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL']).catch(() => {});
  else win.loadFile(join(__dirname, '../renderer/index.html')).catch(() => {});
  return win;
}

/** Recolor the native title bar overlay after the user changed colors. */
export function applyWindowColors(win: BrowserWindow, colors: ThemeColors): void {
  win.setTitleBarOverlay({ ...titleBarColors(colors), height: TITLEBAR_HEIGHT });
  win.setBackgroundColor(colors.background ?? THEME_DEFAULTS.background);
}
