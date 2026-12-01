// Registry of xterm.js instances, keyed by pane id. Terminals live here — not inside Svelte
// components — so re-parenting a pane in the split tree (which remounts its component) never
// restarts its shell. Components only attach/detach the terminal's DOM element.
import { Terminal, type IMarker, type ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { SerializeAddon } from '@xterm/addon-serialize';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import type { Settings } from '@shared/types';
import { THEME_DEFAULTS, type ThemeColors } from '@shared/theme';
import { clipboardKeyHandler, copySelection, paste } from './clipboard';
import { paneById, store } from './store.svelte';

export const theme: ITheme = {
  background: '#1e1e1e',
  foreground: '#cccccc',
  cursor: '#aeafad',
  selectionBackground: '#264f78',
  black: '#000000',
  red: '#cd3131',
  green: '#0dbc79',
  yellow: '#e5e510',
  blue: '#2472c8',
  magenta: '#bc3fbc',
  cyan: '#11a8cd',
  white: '#e5e5e5',
  brightBlack: '#666666',
  brightRed: '#f14c4c',
  brightGreen: '#23d18b',
  brightYellow: '#f5f543',
  brightBlue: '#3b8eea',
  brightMagenta: '#d670d6',
  brightCyan: '#29b8db',
  brightWhite: '#e5e5e5',
};

export interface Entry {
  term: Terminal;
  fit: FitAddon;
  search: SearchAddon;
  serialize: SerializeAddon;
  webgl: WebglAddon | null;
  el: HTMLDivElement;
  opened: boolean;
  spawned: boolean;
  onFocus: () => void;
  /** Where the last command's output starts / ends (OSC 133 C / D), for `latm read --last-command`. */
  cmdStart: IMarker | null;
  cmdEnd: IMarker | null;
}

const entries = new Map<string, Entry>();
/** Last screen of a pane that was put to sleep, shown again on wake. */
const snapshots = new Map<string, string>();

window.lanterm.pty.onData((paneId, chunk) => entries.get(paneId)?.term.write(chunk));
window.lanterm.pty.onExit((paneId, code) => {
  const e = entries.get(paneId);
  if (!e) return;
  e.spawned = false;
  store.exited[paneId] = code;
});

function currentSettings(): Settings | undefined {
  return store.ui?.settings;
}

/** The terminal palette with the user's background and text colors. */
function themeFor(c: ThemeColors | undefined): ITheme {
  return { ...theme, background: c?.background ?? THEME_DEFAULTS.background, foreground: c?.text ?? THEME_DEFAULTS.text };
}

function create(paneId: string): Entry {
  const s = currentSettings();
  const term = new Terminal({
    fontFamily: s?.fontFamily,
    fontSize: s?.fontSize,
    cursorBlink: true,
    allowProposedApi: true,
    scrollback: 10000,
    theme: themeFor(s?.colors),
  });
  const fit = new FitAddon();
  const search = new SearchAddon();
  const serialize = new SerializeAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.loadAddon(serialize);
  term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri)));

  const el = document.createElement('div');
  el.className = 'xterm-host';

  const entry: Entry = {
    term,
    fit,
    search,
    serialize,
    webgl: null,
    el,
    opened: false,
    spawned: false,
    onFocus: () => {},
    cmdStart: null,
    cmdEnd: null,
  };
  // Shell integration marks (also read by main): remember where command output begins and ends.
  term.parser.registerOscHandler(133, (data) => {
    if (data[0] === 'C') {
      entry.cmdStart?.dispose();
      entry.cmdEnd?.dispose();
      entry.cmdStart = term.registerMarker(0) ?? null;
      entry.cmdEnd = null;
    } else if (data[0] === 'D' && entry.cmdStart && !entry.cmdEnd) {
      entry.cmdEnd = term.registerMarker(0) ?? null;
    }
    return false; // not consumed: nothing else to do with it
  });

  const clip = clipboardKeyHandler(term, paneId);
  term.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      store.searchPaneId = paneId;
      return false;
    }
    return clip(e);
  });
  term.onData((data) => window.lanterm.pty.write(paneId, data));
  term.onResize(({ cols, rows }) => window.lanterm.pty.resize(paneId, cols, rows));
  // Right-click: copy if there is a selection, otherwise paste.
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!copySelection(term)) void paste(term, paneId);
  });
  el.addEventListener('focusin', () => entry.onFocus());

  entries.set(paneId, entry);
  return entry;
}

/** Moves the pane's terminal element into `host`, creating the terminal on first use. */
export function attach(paneId: string, host: HTMLElement, onFocus: () => void): Entry {
  const e = entries.get(paneId) ?? create(paneId);
  e.onFocus = onFocus;
  if (e.el.parentElement !== host) host.appendChild(e.el);
  if (!e.opened) {
    e.term.open(e.el);
    e.opened = true;
    const snap = snapshots.get(paneId);
    if (snap) {
      snapshots.delete(paneId);
      e.term.write(snap + '\x1b[0m\r\n\x1b[2m──── restored after sleep ────\x1b[0m\r\n');
    }
  }
  return e;
}

export function detach(paneId: string, host: HTMLElement): void {
  const e = entries.get(paneId);
  if (e && e.el.parentElement === host) host.removeChild(e.el);
}

/** Fits to the container (if it has a size) and spawns the shell on first call. */
export function fitAndSpawn(paneId: string): void {
  const e = entries.get(paneId);
  if (!e || !e.opened) return;
  if (e.el.clientWidth > 0 && e.el.clientHeight > 0) {
    try {
      e.fit.fit();
    } catch {
      // Not measurable yet.
    }
  }
  if (!e.spawned && !(paneId in store.exited)) {
    const pane = paneById(paneId);
    if (!pane) return;
    e.spawned = true;
    void window.lanterm.pty
      .spawn(paneId, { shell: JSON.parse(JSON.stringify(pane.shell)), cwd: pane.cwd, cols: e.term.cols, rows: e.term.rows })
      .catch((err: unknown) => {
        e.spawned = false;
        e.term.write(`\r\n\x1b[31mCould not start shell: ${String(err)}\x1b[0m\r\n`);
        store.exited[paneId] = -1;
      });
  }
}

/** WebGL only for the visible project (Chromium caps WebGL contexts at ~16). */
export function setWebgl(paneId: string, on: boolean): void {
  const e = entries.get(paneId);
  if (!e || !e.opened) return;
  if (on && !e.webgl) {
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl.dispose();
        if (e.webgl === webgl) e.webgl = null;
      });
      e.term.loadAddon(webgl);
      e.webgl = webgl;
    } catch {
      e.webgl = null; // DOM renderer fallback
    }
  } else if (!on && e.webgl) {
    e.webgl.dispose();
    e.webgl = null;
  }
}

export function focus(paneId: string): void {
  entries.get(paneId)?.term.focus();
}

export function get(paneId: string): Entry | undefined {
  return entries.get(paneId);
}

/**
 * Text of a pane as the user sees it (wrapped rows joined back into lines, trailing blanks dropped):
 * the last `lines` lines, or only the last command's output. null = no terminal (project asleep).
 */
export function readText(paneId: string, opts: { lines: number; lastCommand: boolean }): string | null {
  const e = entries.get(paneId);
  if (!e) return null;
  const b = e.term.buffer.active;
  let from = 0;
  let to = b.length;
  if (opts.lastCommand) {
    if (!e.cmdStart || e.cmdStart.isDisposed || e.cmdStart.line < 0) throw new Error('No command output to read in that pane (its shell has not reported a command yet, or it scrolled away).');
    from = e.cmdStart.line;
    if (e.cmdEnd && !e.cmdEnd.isDisposed && e.cmdEnd.line >= from) to = e.cmdEnd.line;
  }
  const out: string[] = [];
  for (let i = from; i < to; i++) {
    const line = b.getLine(i);
    if (!line) continue;
    const text = line.translateToString(true);
    if (line.isWrapped && out.length) out[out.length - 1] += text;
    else out.push(text);
  }
  while (out.length && !out[out.length - 1]!.trim()) out.pop();
  const n = Math.max(1, Math.min(opts.lines, 10_000));
  return out.slice(-n).join('\n');
}

export function restart(paneId: string, focus = true): void {
  const e = entries.get(paneId);
  if (!e) return;
  window.lanterm.pty.kill(paneId);
  e.spawned = false;
  e.term.reset();
  fitAndSpawn(paneId);
  if (focus) e.term.focus();
}

export function dispose(paneId: string, opts: { kill: boolean; snapshot?: boolean }): void {
  const e = entries.get(paneId);
  if (opts.kill) window.lanterm.pty.kill(paneId);
  if (!e) return;
  if (opts.snapshot && e.opened) {
    try {
      const snap = e.serialize.serialize({ scrollback: 1000 });
      if (snap.trim()) snapshots.set(paneId, snap);
    } catch {
      // ignore
    }
  }
  entries.delete(paneId);
  e.webgl?.dispose();
  e.term.dispose();
  e.el.remove();
}

export function applySettings(s: Settings): void {
  const t = themeFor(s.colors);
  for (const e of entries.values()) {
    const cur = e.term.options.theme;
    if (cur?.background !== t.background || cur?.foreground !== t.foreground) e.term.options.theme = t;
    if (e.term.options.fontFamily !== s.fontFamily) e.term.options.fontFamily = s.fontFamily;
    if (e.term.options.fontSize !== s.fontSize) e.term.options.fontSize = s.fontSize;
    if (e.el.clientWidth > 0) {
      try {
        e.fit.fit();
      } catch {
        // ignore
      }
    }
  }
}

/** Re-fit every visible terminal (DPI / monitor change). */
export function refitAll(): void {
  for (const e of entries.values()) {
    if (e.el.clientWidth > 0) {
      try {
        e.fit.fit();
      } catch {
        // ignore
      }
    }
  }
}
