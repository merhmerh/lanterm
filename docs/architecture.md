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
  root: PaneNode;
  activePaneId: string;
}

interface AppState {
  version: 1;
  projects: Project[];
  visibleProjectId: string | null;
  settings: { fontFamily: string; fontSize: number; startWithWindows: boolean };
  window: { x: number; y: number; width: number; height: number; maximized: boolean };
}
```

Runtime-only state (not persisted): pane status (`sleeping | starting | running`), foreground-command flag, background job count, last-output timestamp.

## Main process modules

### StateStore
- Location: `%APPDATA%\myterm\state.json`.
- Debounced save (~500 ms) after any change; flush immediately on Quit.
- Atomic write: write `state.json.tmp`, then rename over `state.json`. Keep one `state.json.bak`.
- Schema `version` field for future migrations.

### PtyManager
- node-pty with `useConptyDll: true` (bundled newer `conpty.dll` + `OpenConsole.exe`).
- One pty per pane. Each spawned shell is assigned to a **Windows Job Object** with kill-on-close so closing a pane kills the whole tree.
- Output is **batched** (~4–8 ms or size threshold) and sent to the renderer as a single chunk per pane.
- Spawn commands:
  - PowerShell: `pwsh.exe` (fallback `powershell.exe`) `-NoLogo -NoExit -Command ". '<integration.ps1>'"`, cwd = pane cwd.
  - cmd: `cmd.exe /K "<integration.cmd>"` (prompt-based OSC via `PROMPT` env).
  - WSL: `wsl.exe -d <distro> --cd <linuxPath> -- <shell bootstrap>` — detect the user's login shell and source the matching snippet.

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

For WSL snippets, the script files are reached via `\\wsl$`-independent means (pass content through env var or write to `/tmp` on spawn) — decide during implementation.

### IdleMonitor
Every 60 s, for each non-visible running project, sleep it if all panes satisfy: at prompt, job count 0, no Windows child processes (checked on the shell PID), and last output > 10 min ago. Sleep = kill ptys, keep layout + cwd, mark `sleeping`.

### Window / tray
- Show window ASAP (`ready-to-show`), then spawn visible project's shells.
- ✕ → `hide()`. Tray: Show / Quit. Quit flushes state and kills all ptys.
- Autostart via `app.setLoginItemSettings` (`openAsHidden`).
- Block browser accelerators by removing the application menu (`Menu.setApplicationMenu(null)`): Electron's reload/devtools/zoom/close shortcuts all come from the default menu, so without it those keys reach xterm. (`before-input-event` + `preventDefault` would also swallow the key from the page, so it is only used for the dev-only F12 DevTools toggle.) Visual zoom is locked to 1; navigation is blocked and `window.open` of http(s) links goes to the default browser.
- Single-instance lock: second launch focuses the existing window.

## Renderer

- **Sidebar**: project list, status dot (running / 💤), add/rename/delete/reorder.
- **SplitView**: recursive component over `PaneNode`, own lightweight divider drag (no library).
- **TerminalPane**: one xterm.js `Terminal` per pane, kept alive while the pane's shell runs (even if its project is hidden).
  - Addons: fit, search, web-links, serialize (for optional sleep snapshots), webgl.
  - **WebGL addon is attached only for panes in the visible project**; disposed when the project is hidden to stay under Chromium's ~16 WebGL context cap.
- Pane header: shell label, cwd, Split right / Split down / shell picker / close.

## IPC surface (keep small)

Renderer → main: `state:get`, `state:update(patch)`, `pty:spawn(paneId, {shell, cwd, cols, rows})`, `pty:write(paneId, data)`, `pty:resize(paneId, cols, rows)`, `pty:kill(paneId)`, `shells:list` (incl. WSL distros).

Main → renderer: `pty:data(paneId, chunk)`, `pty:exit(paneId, code)`, `pane:cwd(paneId, cwd)`, `pane:status(paneId, status)`.

Channel names and the `window.myterm` API type live in `src/shared/types.ts`.

## Packaging
- electron-builder, NSIS installer, x64.
- `conpty.dll` + `OpenConsole.exe` ship inside node-pty ≥ 1.1 (`prebuilds/win32-x64/conpty/`), so no separate download. node-pty must be `asarUnpack`ed.
- Renderer bundled to a single JS/CSS file; no runtime fetches.
