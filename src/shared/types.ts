// Domain + IPC types shared by main, preload and renderer.
import type { ThemeColors } from './theme';

export type ShellKind =
  | { type: 'powershell'; exe: 'pwsh' | 'powershell' }
  | { type: 'cmd' }
  | { type: 'wsl'; distro: string };

export interface Pane {
  id: string;
  shell: ShellKind;
  /** Windows path for Windows shells, Linux path for WSL. Empty = home directory. */
  cwd: string;
  /** Optional name shown in the pane header ("dev server"); also how `latm` finds the pane. */
  name?: string;
}

export type SplitDir = 'row' | 'column';

export type PaneNode =
  | { kind: 'split'; id: string; dir: SplitDir; sizes: number[]; children: PaneNode[] }
  | { kind: 'leaf'; id: string; pane: Pane };

export interface Project {
  id: string;
  name: string;
  color?: string;
  /** null = project with no panes (shows an "open terminal" button). */
  root: PaneNode | null;
  activePaneId: string | null;
  /**
   * Icon shown before the name instead of the color dot: a small image data URL, set from the
   * project menu ("Set icon…") or by running `latm set-icon` in one of its panes.
   */
  icon?: string;
  /**
   * The built-in projectless "Quick shell" workspace. Exactly one exists; it is shown by its own
   * button above the project list and can't be renamed, reordered or deleted.
   */
  scratch?: true;
}

export interface Settings {
  fontFamily: string;
  fontSize: number;
  startWithWindows: boolean;
  /** Check GitHub Releases in the background and download new versions (installed on restart). */
  autoUpdate: boolean;
  /**
   * Let `latm` / the MCP server control panes (up, restart, stop, run, send, split, …) when called
   * from outside a Lanterm pane, e.g. an AI agent in another app. Off: outside callers are read-only.
   */
  outsideControl: boolean;
  defaultShell: ShellKind;
  /** Sidebar width in px (dragged by its edge). */
  sidebarWidth: number;
  /** Sidebar collapsed to a narrow icon rail. */
  sidebarCollapsed: boolean;
  /** User colors; a missing key uses the built-in default (see shared/theme.ts). */
  colors: ThemeColors;
}

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface AppState {
  version: 1;
  projects: Project[];
  visibleProjectId: string | null;
  settings: Settings;
  window: WindowBounds;
}

/** The part of AppState the renderer owns and sends to main on every change. */
export type UiState = Omit<AppState, 'window'>;

export interface ShellOption {
  label: string;
  shell: ShellKind;
}

/** A pane's folder, for finding the project's icon. */
export interface IconLookup {
  shell: ShellKind;
  cwd: string;
}

/** A folder searched for a project icon: the icon found (and its file, relative to the folder) or why not. */
export type IconResult = { icon: string; file: string } | { error: string };

export interface SpawnOptions {
  shell: ShellKind;
  cwd: string;
  cols: number;
  rows: number;
}

/** Auto-update progress, pushed from main (installed builds only; dev builds report 'unsupported'). */
export type UpdateStatus =
  | { state: 'unsupported' }
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'none'; checkedAt: number }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }
  | { state: 'error'; message: string };

/** API exposed on `window.lanterm` by the preload script. */
export interface LantermApi {
  state: {
    get(): Promise<AppState>;
    save(state: UiState): void;
  };
  shells: {
    list(): Promise<ShellOption[]>;
  };
  pty: {
    spawn(paneId: string, opts: SpawnOptions): Promise<void>;
    write(paneId: string, data: string): void;
    resize(paneId: string, cols: number, rows: number): void;
    kill(paneId: string): void;
    /**
     * How to paste into this pane right now: 'native' = the shell (PowerShell at its prompt)
     * pastes from the clipboard itself; 'text' = send the text through the terminal.
     */
    pasteMode(paneId: string): Promise<'native' | 'text'>;
    /** Ask the shell to paste natively (only after pasteMode returned 'native'). */
    pasteNative(paneId: string): void;
    /** Whether any of these panes is running a command / child processes (close would interrupt it). */
    busy(paneIds: string[]): Promise<boolean>;
    /** The command running in the pane, else the last one it ran (shell integration), or null. */
    command(paneId: string): Promise<string | null>;
    /** Stop the pane's command (Ctrl+C) if it is running, then run it again. */
    rerun(paneId: string): void;
    onData(cb: (paneId: string, chunk: string) => void): () => void;
    onExit(cb: (paneId: string, code: number) => void): () => void;
  };
  pane: {
    onCwd(cb: (paneId: string, cwd: string) => void): () => void;
  };
  /** The `latm` CLI: main asks the renderer to do UI-owned work (src/main/cli, lib/cli.ts). */
  cli: {
    onRequest(cb: (id: number, op: string, args: Record<string, unknown>) => void): () => void;
    reply(id: number, ok: boolean, data: unknown): void;
    /** The renderer has loaded its state and can take requests. */
    ready(): void;
    /** Whether `latm` is on the user PATH (usable in other terminals). */
    pathGet(): Promise<boolean>;
    /** Add / remove Lanterm's command folder on the user PATH; resolves to the new state. */
    pathSet(on: boolean): Promise<boolean>;
  };
  project: {
    /** Main put a project to sleep (idle rules met); its ptys are already gone. */
    onSlept(cb: (projectId: string) => void): () => void;
    /** Let the user pick an image file (opens in the first folder); its data URL, or null if cancelled/unusable. */
    pickIcon(folders: IconLookup[]): Promise<string | null>;
    /** "New project from folder…": a folder dialog. `shell` is set for WSL folders (\\wsl.localhost\…). */
    pickFolder(): Promise<{ name: string; cwd: string; shell: ShellKind | null } | null>;
  };
  app: {
    quit(): void;
  };
  update: {
    /** Running app version + current update status. */
    get(): Promise<{ version: string; status: UpdateStatus }>;
    /** Check now (a found update downloads in the background). */
    check(): void;
    /** Quit and run the downloaded installer, then relaunch. */
    install(): void;
    onStatus(cb: (status: UpdateStatus) => void): () => void;
  };
  clipboard: {
    readText(): Promise<string>;
    writeText(text: string): void;
  };
}

export const IPC = {
  stateGet: 'state:get',
  stateSave: 'state:save',
  shellsList: 'shells:list',
  ptySpawn: 'pty:spawn',
  ptyWrite: 'pty:write',
  ptyResize: 'pty:resize',
  ptyKill: 'pty:kill',
  ptyData: 'pty:data',
  ptyExit: 'pty:exit',
  paneCwd: 'pane:cwd',
  projectSlept: 'project:slept',
  appQuit: 'app:quit',
  updateGet: 'update:get',
  updateCheck: 'update:check',
  updateInstall: 'update:install',
  updateStatus: 'update:status',
  ptyPasteMode: 'pty:pasteMode',
  ptyPasteNative: 'pty:pasteNative',
  ptyBusy: 'pty:busy',
  ptyCommand: 'pty:command',
  ptyRerun: 'pty:rerun',
  cliRequest: 'cli:request',
  cliReply: 'cli:reply',
  cliReady: 'cli:ready',
  projectPickIcon: 'project:pickIcon',
  projectPickFolder: 'project:pickFolder',
  cliPathGet: 'cli:pathGet',
  cliPathSet: 'cli:pathSet',
  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
} as const;

export function shellLabel(shell: ShellKind): string {
  switch (shell.type) {
    case 'powershell':
      return shell.exe === 'pwsh' ? 'PowerShell' : 'Windows PowerShell';
    case 'cmd':
      return 'Command Prompt';
    case 'wsl':
      return shell.distro;
  }
}

export function sameShell(a: ShellKind, b: ShellKind): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
