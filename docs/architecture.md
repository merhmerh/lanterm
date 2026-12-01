# myterm — Architecture

## Overview

```
┌──────────────────────── Electron main process (TS) ────────────────────────┐
│  StateStore      PtyManager           ShellIntegration     IdleMonitor     │
│  (state.json,    (node-pty + bundled  (inject OSC 7/133    (10-min sleep   │
│   atomic save)    ConPTY, job objects) snippets per shell)  rules)         │
│  Tray / window lifecycle / autostart / accelerator blocking                │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ typed IPC (preload, contextIsolation on)
┌───────────────────────────────┴──── Renderer (Svelte 5 + Vite) ────────────┐
│  Sidebar (projects)  │  SplitView (PaneNode tree)  │  TerminalPane (xterm) │
└────────────────────────────────────────────────────────────────────────────┘
```

## Data model

```ts
type ShellKind =
  | { type: 'powershell'; exe: 'pwsh' | 'powershell' }
  | { type: 'cmd' }
  | { type: 'wsl'; distro: string };

type PaneNode =
  | { kind: 'split'; id: string; dir: 'row' | 'column'; sizes: number[]; children: PaneNode[] }
  | { kind: 'leaf'; id: string; pane: Pane };

interface Pane {
  id: string;
  shell: ShellKind;
  cwd: string;            // Windows path for Windows shells, Linux path for WSL
}

interface Project {
  id: string;
  name: string;
  color?: string;
  root: PaneNode | null;      // null = project with no panes
  activePaneId: string | null;
  scratch?: true;             // the built-in "Quick shell"; exactly one, kept first in `projects`
}

interface AppState {
  version: 1;
  projects: Project[];
  visibleProjectId: string | null;
  settings: { fontFamily: string; fontSize: number; startWithWindows: boolean; defaultShell: ShellKind; sidebarWidth: number; sidebarCollapsed: boolean };
  window: { x?: number; y?: number; width: number; height: number; maximized: boolean };
}
```

**Ownership:** the renderer owns everything except `window` (`UiState`) and sends the whole `UiState` to main on every change (`state:save`); main validates it, merges window bounds it tracks itself, and debounces the write. One writer per field, no merge conflicts. Main validates/repairs the file on load (falls back to `state.json.bak`, then defaults).

Runtime-only state (not persisted): pane status (`sleeping | starting | running`), foreground-command flag, background job count, last-output timestamp.

## Main process modules

### StateStore
- Location: `%APPDATA%\myterm\state.json`.
- Debounced save (~500 ms) after any change; flush immediately on Quit.
- Atomic write: write `state.json.tmp`, then rename over `state.json`. Keep one `state.json.bak`.
- Schema `version` field for future migrations.

### PtyManager
- node-pty with `useConptyDll: true` (bundled newer `conpty.dll` + `OpenConsole.exe`).
- One pty per pane. Each spawned shell is assigned to a **Windows Job Object** with kill-on-close so closing a pane kills the whole tree (`winJob.ts`, via the `koffi` FFI — no native build step). The job's active-process count is how the idle monitor detects child processes. If the app crashes, the OS closes the job handles and the trees die too.
- Scans output for OSC 7 / 133 / 1337 (keeping an unterminated tail across chunks) to track cwd, prompt state and job count.
- If spawn fails (e.g. saved cwd no longer exists) it retries in the home directory.
- **Spare PowerShell:** PowerShell needs ~0.5 s (runtime + profile + PSReadLine + first prompt) before you can type. PtyManager keeps one pre-warmed spare per PowerShell flavour that has been used (plus the default shell, 4 s after startup). The spare runs `myterm.ps1` + `myterm-spare.ps1`: it loads PSReadLine, warms the prompt, emits `OSC 1337;myterm-spare-ready`, then waits *without echo* for `<folder>\r` on stdin. A new PowerShell pane adopts the ready spare (re-keyed to the pane id, resized, folder written), so its prompt appears in ~80 ms; a replacement spare starts 1.5 s later. Spares are invisible to the idle monitor and die with the app (Job Object).
- ConPTY sends `ESC[c` (device attributes) at startup and waits ~3 s for an answer. xterm.js answers for normal panes; for spares PtyManager answers itself and strips the query from the held-back output so it isn't answered twice on adoption.
- Output is **batched** (~4–8 ms or size threshold) and sent to the renderer as a single chunk per pane.
- Spawn commands:
  - PowerShell: `pwsh.exe` (fallback `powershell.exe`) `-NoLogo -NoExit -EncodedCommand <myterm.ps1>`, cwd = pane cwd. `-EncodedCommand` runs after the user's profile and is not subject to execution policy.
  - cmd: `cmd.exe` with `PROMPT` = OSC prefix + user's PROMPT (default `$P$G`) + OSC suffix.
  - WSL: `wsl.exe -d <distro> --cd ~ --exec sh -c '. "$MYTERM_SI/wsl-bootstrap.sh"'` with `MYTERM_SI=<integration dir>`, `MYTERM_CWD=<linux path>` and `WSLENV=MYTERM_SI/p:MYTERM_CWD/u` (WSL translates the path). The bootstrap `cd`s into `MYTERM_CWD`, falling back to `~` if it no longer exists (`--cd` would fail hard). The bootstrap reads the login shell from `getent passwd` and starts it with the matching snippet: bash `--rcfile`, zsh via a temp `ZDOTDIR` that chains the user's files, fish `-C source`.

### ShellIntegration
Injected automatically at spawn; the user never edits a profile.

| Signal | Escape | Purpose |
|---|---|---|
| Current dir | `OSC 7 ; file://host/path ST` | track pane cwd (split + restore) |
| Prompt start | `OSC 133 ; A` | at prompt |
| Command start | `OSC 133 ; C` | foreground command running |
| Command done | `OSC 133 ; D ; <exit>` | back to idle |
| Job count | `OSC 1337 ; myterm-jobs=<n>` (custom) | background jobs (bash/zsh/fish) |

Snippets live in `resources/shell-integration/` for: PowerShell (5.1 & 7), cmd, bash, zsh, fish. Each must chain the user's existing prompt rather than replacing it.

cmd has no pre-exec hook, so it never emits `133;C`; for cmd the idle monitor relies on the job's process count instead.

### IdleMonitor
Every 60 s, for each non-visible running project, sleep it if all panes satisfy: at prompt, job count 0, no Windows child processes (Job Object process count = 1; skipped for WSL panes, whose children are invisible to Windows), and last output > 10 min ago. Unknown = busy (e.g. no integration mark seen yet). Sleep = kill ptys, keep layout + cwd, notify renderer (`project:slept`). The renderer keeps the last 1000 lines (serialize addon) and replays them above the fresh prompt on wake. `MYTERM_IDLE_MS` / `MYTERM_IDLE_CHECK_MS` env vars shorten the timings for tests.

### Window / tray
- Show window ASAP (`ready-to-show`), then spawn visible project's shells.
- ✕ → `hide()`. Tray: Show / Quit. Quit flushes state and kills all ptys.
- Autostart via `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })` (installed builds only); `--hidden` skips showing the window.
- Window bounds/maximized are saved and restored (ignored if off-screen).
- Block browser accelerators by removing the application menu (`Menu.setApplicationMenu(null)`): Electron's reload/devtools/zoom/close shortcuts all come from the default menu, so without it those keys reach xterm. (`before-input-event` + `preventDefault` would also swallow the key from the page, so it is only used for the dev-only F12 DevTools toggle.) Visual zoom is locked to 1; navigation is blocked and `window.open` of http(s) links goes to the default browser.
- Single-instance lock: second launch focuses the existing window.

## Renderer

- **Sidebar**: Quick shell row, pinned "+ New" header button, project list (scrolls on its own; filter box above 10 projects), status dot (running / 💤), project colour as a left bar, "…"/right-click menu (rename, move, sleep, colour swatches, delete). Width is draggable and saved (`settings.sidebarWidth`).
- **Frameless window**: `titleBarStyle: 'hidden'` + `titleBarOverlay` (native min/max/close, snap layouts; height `--titlebar-h` = 34px, colour = `--header-bg`). The top row is app UI: the sidebar's top row (brand, Settings, collapse) and the headers of panes touching the top edge are drag regions (`.drag`, controls opt out); the top-right pane header pads by `--wco-right` (measured from `navigator.windowControlsOverlay`). With no panes, `App` shows a drag strip. The sidebar collapses to a 52px rail of project badges (`settings.sidebarCollapsed`).
- **Settings** is a page over the terminal area (sidebar stays; picking a project or Done/Esc closes it), grouped cards, changes apply live. **Font** lists installed monospace families (`lib/fonts.ts`: Local Font Access API, filtered by equal glyph widths on a canvas). The active pane (when a project has several) is marked by an accent dot before its shell name.
- **Dialogs**: one app-level `ConfirmDialog` (`store.confirm`) for destructive actions — deleting a project always asks; closing a pane asks only when `pty:busy` reports a running command, background job or child process. Destructive dialogs focus Cancel.
- **SplitView**: recursive component over `PaneNode`, own lightweight divider drag (no library).
- **Terminal registry** (`lib/terminals.ts`): one xterm.js `Terminal` per pane, owned outside Svelte components and keyed by pane id. Components (`TerminalHost`) only move the terminal's DOM element in/out, so restructuring the split tree never restarts a shell. Awake projects stay mounted with `display: none` when hidden.
  - Addons: fit, search, web-links, serialize (for optional sleep snapshots), webgl.
  - **WebGL addon is attached only for panes in the visible project**; disposed when the project is hidden to stay under Chromium's ~16 WebGL context cap.
- Pane header: shell label, cwd, Split right / Split down / ⋯ menu (split with a chosen shell, find, restart, clear, close) / close.
- Splitting across Windows ↔ WSL translates the cwd (`C:\x` ↔ `/mnt/c/x`, `shared/cwd.ts`).

## IPC surface (keep small)

Renderer → main: `state:get`, `state:save(uiState)`, `pty:spawn(paneId, {shell, cwd, cols, rows})`, `pty:write(paneId, data)`, `pty:resize(paneId, cols, rows)`, `pty:kill(paneId)`, `pty:busy(paneIds)`, `shells:list` (incl. WSL distros, docker-desktop hidden), `app:quit`.

UI preview without Electron: `pnpm exec vite build --config scripts/ui-preview/vite.config.mjs` builds the renderer with a mocked `window.myterm` into `.tmp/ui-preview`; serve it statically and open `/?n=14` (`n` = project count, `busy` = panes report busy).

Clipboard goes through main (`clipboard:read`, `clipboard:write`) — no browser permission/focus issues. Paste: if the text has newlines and `pty:pasteMode` says the pane is PowerShell at its prompt (OSC 133 A/B) with myterm's paste chord bound (`OSC 1337;myterm-paste=psreadline`), the renderer sends `pty:pasteNative`, which writes Ctrl+Shift+F12 (`ESC[24;6~`); `myterm.ps1` binds that chord to PSReadLine `Paste`, which inserts the clipboard as one editable command. Otherwise `term.paste()` (bracketed paste when the app enabled it).

Main → renderer: `pty:data(paneId, chunk)`, `pty:exit(paneId, code)`, `pane:cwd(paneId, cwd)`, `project:slept(projectId)`.

Channel names and the `window.myterm` API type live in `src/shared/types.ts`.

## Packaging
- electron-builder, NSIS installer, x64.
- `conpty.dll` + `OpenConsole.exe` ship inside node-pty ≥ 1.1 (`prebuilds/win32-x64/conpty/`), so no separate download. node-pty must be `asarUnpack`ed.
- Renderer bundled to a single JS/CSS file; no runtime fetches.
