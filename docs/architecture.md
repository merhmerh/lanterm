# Lanterm — Architecture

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
  name?: string;          // "dev server": header label, `latm` target (≤ 60 chars)
}

interface Project {
  id: string;
  name: string;
  color?: string;
  icon?: string;              // small image data URL (Set icon… / `latm set-icon`); replaces the colour dot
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
- Location: `%APPDATA%\lanterm\state.json`.
- The folder is pinned in main (`app.setPath('userData', %APPDATA%\lanterm)`), so it doesn't follow the product name's casing. `LANTERM_DATA_DIR` overrides it (tests, a second dev copy).
- Pre-rename carry-over (`legacyData.ts`): before the store loads, if `%APPDATA%\lanterm\state.json` doesn't exist but `%APPDATA%\myterm\state.json` (the app's old name) does, `state.json` and `state.json.bak` are copied over (temp file + rename). The old folder is left alone, existing new state is never overwritten, errors are logged and startup continues. Skipped when `LANTERM_DATA_DIR` is set.
- Debounced save (~500 ms) after any change; flush immediately on Quit.
- Atomic write: write `state.json.tmp`, then rename over `state.json`. Keep one `state.json.bak`.
- Schema `version` field for future migrations.

### PtyManager
- node-pty with `useConptyDll: true` (bundled newer `conpty.dll` + `OpenConsole.exe`).
- One pty per pane. Each spawned shell is assigned to a **Windows Job Object** with kill-on-close so closing a pane kills the whole tree (`winJob.ts`, via the `koffi` FFI — no native build step). The job's active-process count is how the idle monitor detects child processes. If the app crashes, the OS closes the job handles and the trees die too.
- Scans output for OSC 7 / 133 / 1337 (keeping an unterminated tail across chunks) to track cwd, prompt state and job count.
- If spawn fails (e.g. saved cwd no longer exists) it retries in the home directory.
- **Spare PowerShell:** PowerShell needs ~0.5 s (runtime + profile + PSReadLine + first prompt) before you can type. PtyManager keeps one pre-warmed spare per PowerShell flavour that has been used (plus the default shell, 4 s after startup). The spare runs `lanterm.ps1` + `lanterm-spare.ps1`: it loads PSReadLine, warms the prompt, emits `OSC 1337;lanterm-spare-ready`, then waits *without echo* for `<folder>|<pane id>|<token>\r` on stdin (the pane identity for the CLI, see below). A new PowerShell pane adopts the ready spare (re-keyed to the pane id, resized, folder written), so its prompt appears in ~80 ms; a replacement spare starts 1.5 s later. Spares are invisible to the idle monitor and die with the app (Job Object).
- ConPTY sends `ESC[c` (device attributes) at startup and waits ~3 s for an answer. xterm.js answers for normal panes; for spares PtyManager answers itself and strips the query from the held-back output so it isn't answered twice on adoption.
- Output is **batched** (~4–8 ms or size threshold) and sent to the renderer as a single chunk per pane.
- Spawn commands:
  - PowerShell: `pwsh.exe` (fallback `powershell.exe`) `-NoLogo -NoExit -EncodedCommand <lanterm.ps1>`, cwd = pane cwd. `-EncodedCommand` runs after the user's profile and is not subject to execution policy.
  - cmd: `cmd.exe` with `PROMPT` = OSC prefix + user's PROMPT (default `$P$G`) + OSC suffix.
  - WSL: `wsl.exe -d <distro> --cd ~ --exec sh -c '. "$LANTERM_SI/wsl-bootstrap.sh"'` with `LANTERM_SI=<integration dir>`, `LANTERM_CWD=<linux path>` and `WSLENV=LANTERM_SI/p:LANTERM_CWD/u` (WSL translates the path). The bootstrap `cd`s into `LANTERM_CWD`, falling back to `~` if it no longer exists (`--cd` would fail hard). The bootstrap reads the login shell from `getent passwd` and starts it with the matching snippet: bash `--rcfile`, zsh via a temp `ZDOTDIR` that chains the user's files, fish `-C source`.

### ShellIntegration
Injected automatically at spawn; the user never edits a profile.

| Signal | Escape | Purpose |
|---|---|---|
| Current dir | `OSC 7 ; file://host/path ST` | track pane cwd (split + restore) |
| Prompt start | `OSC 133 ; A` | at prompt |
| Command start | `OSC 133 ; C` | foreground command running |
| Command done | `OSC 133 ; D ; <exit>` | back to idle |
| Job count | `OSC 1337 ; lanterm-jobs=<n>` (custom) | background jobs (bash/zsh/fish) |
| Command line | `OSC 1337 ; lanterm-cmd=<base64 UTF-8>` (custom, before `133;C`) | what runs, for `latm restart` / panes list (PowerShell: PSReadLine wrapper; bash: `PS0` + `history 1`; zsh `preexec`; fish `fish_preexec`; not cmd) |

Snippets live in `resources/shell-integration/` for: PowerShell (5.1 & 7), cmd, bash, zsh, fish. Each must chain the user's existing prompt rather than replacing it.

cmd has no pre-exec hook, so it never emits `133;C`; for cmd the idle monitor relies on the job's process count instead.

### IdleMonitor
Every 60 s, for each non-visible running project, sleep it if all panes satisfy: at prompt, job count 0, no Windows child processes (Job Object process count = 1; skipped for WSL panes, whose children are invisible to Windows), and last output > 10 min ago. Unknown = busy (e.g. no integration mark seen yet). Sleep = kill ptys, keep layout + cwd, notify renderer (`project:slept`). The renderer keeps the last 1000 lines (serialize addon) and replays them above the fresh prompt on wake. `LANTERM_IDLE_MS` / `LANTERM_IDLE_CHECK_MS` env vars shorten the timings for tests.

### Updater (`updater.ts`)
electron-updater, GitHub provider (`publish` in `electron-builder.yml` → `app-update.yml` in resources), loaded lazily with `require` on the first check so it costs nothing at startup. Installed builds only (`LANTERM_DATA_DIR` copies opt in with `LANTERM_UPDATES=1`).
- Check: `update:check` from Settings, or 15 s after start and every 6 h while `settings.autoUpdate`. `autoDownload` on, `autoInstallOnAppQuit` **off**.
- On `update-downloaded`, `update-pending.json` in userData records `{ version, file }` (the cached installer).
- Next launch (`takePendingUpdate` before the main window is created): show a 340×116 frameless "Updating…" window (inline HTML, user's colours), mark the file `attempted`, spawn the installer with `--updated /S --force-run` (what `quitAndInstall(true, true)` does). The NSIS installer closes running Lanterm (that closes the splash → `app.exit`), installs silently and starts the new version. If we're still alive after 30 s, the install failed: clear the marker and start normally. A marker that is `attempted`, already at the current version or whose file is gone is dropped.
- **Restart now** (`update:install`, sidebar button, tray item): flush state, kill ptys, destroy window/tray, same splash + installer path (relaunches the old version if it fails).
- Status goes to the renderer as `update:status` (`UpdateStatus` in `shared/types.ts`); `lib/updates.svelte.ts` holds it.

### CLI: `latm` (`src/main/cli`, client in `cli/`)
Request/response over a named pipe served by main (D17). User-facing behaviour: spec.md → Command line.
- **Pipe** `\\.\pipe\lanterm-<user>` (+ `-<sha256(LANTERM_DATA_DIR)[:8]>` for test/second copies; `cli/pipeName.ts` and `cli/pipe.go` compute the same). One JSON line in (`{v, op, args, token, cwd, distro}`), one out (`{ok, data}` / `{ok:false, error, code}`), then close (`server.ts`).
- **Identity**: `buildSpawn` gives every pane `LANTERM_PIPE`, `LANTERM_PANE` and `LANTERM_TOKEN` (random per spawn; `PtyManager.paneForToken`), and lists all three in `WSLENV` without flags, so they reach WSL panes, a `wsl` typed in a Windows pane, and come back out to `latm.exe` through interop. Spare PowerShells get theirs on adoption (`<folder>|<pane>|<token>` on stdin, `lanterm-spare.ps1`). No token or a stale one = caller outside Lanterm: only `version`, `list`, `panes`, `read`, `new`, `show`, `focus`, `set-icon` (`ops.ts` `OUTSIDE_OK`), unless `settings.outsideControl` ("Let apps outside Lanterm control panes", Settings → Command line) is on; then every op works. An outside caller's project is the one with a pane whose folder is the caller's folder or contains it (closest wins), else lies inside it (`callerFor`); notices over the pane say "from outside Lanterm".
- **Ops** (`ops.ts`): main owns resolving targets (`targets.ts`: `project:pane`, UUID prefixes, names, command lines), pty writes and waiting (`PtyManager.waitFor`: checked on each output chunk + every 100 ms). UI-owned work goes to the renderer through `RendererBridge` (`cli:request` → `lib/cli.ts` → `cli:reply`; queued until `cli:ready`): `newProject`, `show`, `wake`, `rename`, `sleep`, `setIcon`, `notice`, `restartShell`, `setPaneName`, `split` (keeps the active pane, so the keyboard stays put), `focus`, `read`. CLI requests never move focus or switch the visible project unless asked (`show`, `focus`, `new`).
- **Up** (`up`): in the caller's project (or `--project`), excluding the caller's pane: a pane named `--name`, else running the command, else idle after running it last, else named after it → stop + run (refused if busy with another command); none → `split` the caller's pane, name the new pane after the command (names persist; command history doesn't) and start it.
- **Read** (`read`): the renderer reads the xterm buffer (`terminals.readText`: wrapped rows joined, trailing blanks dropped, last N lines). `--last-command` uses xterm markers placed by an OSC 133 handler in `terminals.ts` at `C` (output start) and `D` (end).
- **User PATH** (`userPath.ts`, Settings → Command line): reads `HKCU\Environment\Path` with `reg query`; adding/removing runs a small PowerShell script that keeps the value's registry type (REG_EXPAND_SZ stays expandable), dedupes our folder, and broadcasts the environment change. The switch shows the registry's state; nothing is stored in `state.json`.
- **Restart** (`rerun`): command = the running one, else the last one (OSC 1337 `lanterm-cmd`; cmd: only what `latm run` typed, which also marks it running until cmd's next prompt). If running: Ctrl+C, wait for the prompt (5 s, then once more 3 s), answering cmd's `Terminate batch job (Y/N)?` with `Y`; then wait for the prompt to finish drawing (OSC 133 B, PowerShell/cmd) and type the command + Enter. A notice is shown over the target pane.
- **MCP** (`cli/mcp.go`, `latm mcp`): an MCP server over stdio (JSON-RPC 2.0, one message per line) that the agent starts as its child, so it inherits the pane's `LANTERM_TOKEN` and acts as that pane. Each tool is one pipe op (`up`, `restart`, `stop`, `read`, `panes`, `list`, `run`, `send`, `split`, `name_pane`, `notify`); requests run concurrently. The `initialize` reply carries the agent rules (`aiRules`: never start a dev server yourself, use `up`) as server instructions. Without a token it asks Lanterm (`version` → `outsideControl`) at start: off → only `list`, `panes`, `read` are offered, so a user-scope registration is harmless in other apps; on → every tool, with outside wording in the rules and target descriptions (the agent's working folder picks the project). Toggling the setting takes effect when the agent restarts its MCP server. `latm hook` also works outside panes when the setting is on (the `guard` op is refused otherwise, which allows the command).
- **Agent setup** (`cli/setup.go`): nothing is installed by Lanterm (D18). `latm setup-mcp` (= `latm help --ai`) prints steps for the agent that runs it: the `mcp add` line for Claude Code / Codex / Gemini CLI with this exe's absolute path (from WSL the shim's own path, passed as `LATM_SELF`), a generic `mcpServers` entry, the Claude Code hook, and the rules.
- **Hook** (`latm hook`, Claude Code PreToolUse on `Bash|PowerShell`): splits the tool's command line into simple commands (drops redirections, `&`, `nohup`), asks the `guard` op whether one of them runs in, was last run in, or names another pane of the caller's project, and if so exits 2 with a message pointing to `latm up`. Outside a pane, or on any error, it allows the command.
- **Client** (`cli/`, Go, no dependencies): `latm.exe` + identical `lanterm.exe` built by `scripts/build-cli.mjs` into `resources/shell-integration/bin` (gitignored; shipped via `extraResources`). The `latm` / `lanterm` sh shims there run `latm.exe` from WSL, passing `LATM_CWD` / `LATM_DISTRO` via `WSLENV`. That folder is appended to every pane's PATH (`buildSpawn`; `wsl-bootstrap.sh` for WSL). `latm start` launches `<install>\Lanterm.exe` (three folders up from the exe, or `LANTERM_EXE`). A call takes ~15 ms from Windows.

### Window / tray
- Show window ASAP (`ready-to-show`), then spawn visible project's shells.
- ✕ → `hide()`. Tray: Show / Quit. Quit flushes state and kills all ptys.
- Autostart via `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })` (installed builds only); `--hidden` skips showing the window.
- Window bounds/maximized are saved and restored (ignored if off-screen).
- Block browser accelerators by removing the application menu (`Menu.setApplicationMenu(null)`): Electron's reload/devtools/zoom/close shortcuts all come from the default menu, so without it those keys reach xterm. (`before-input-event` + `preventDefault` would also swallow the key from the page, so it is only used for the dev-only F12 DevTools toggle.) Visual zoom is locked to 1; navigation is blocked and `window.open` of http(s) links goes to the default browser.
- Single-instance lock: second launch focuses the existing window.

## Renderer

- **Sidebar**: Quick shell row, pinned "+ New" header button (its arrow: **New project from folder…** → `project:pickFolder`, a folder dialog in main; `\\wsl.localhost\<distro>\…` folders become WSL panes), project list (scrolls on its own; filter box above 10 projects), no status indicator or row tooltip (the selected row is its background), a project's own icon (or else its colour as a small dot) before its name, "…"/right-click menu (rename, move, sleep, colour swatches, Set icon… / Remove icon, delete). Width is draggable and saved (`settings.sidebarWidth`).
- **Frameless window**: `titleBarStyle: 'hidden'` + `titleBarOverlay` (native min/max/close, snap layouts; height `--titlebar-h` = 34px, colour = `--header-bg`, recoloured by main via `setTitleBarOverlay` when the user's colours change). The top row is app UI: the sidebar's top row (brand, Settings, collapse) and the headers of panes touching the top edge are drag regions (`.drag`, controls opt out); the top-right pane header pads by `--wco-right` (measured from `navigator.windowControlsOverlay`). With no panes, `App` shows a drag strip. The sidebar collapses to a 52px rail of project badges (`settings.sidebarCollapsed`; the project's icon, else its initials).
- **Project icons** (`Project.icon`, a data URL in `state.json`, validated `data:image/…` ≤ 100 KB) replace the colour dot in the sidebar and the initials in the rail. Nothing is looked up in the background; an icon is only set when asked:
  - **Set icon…** (project menu) opens a native file dialog in main (`project:pickIcon`, starting in the project's first pane folder, WSL via `\\wsl.localhost\<distro>`).
  - **`latm set-icon`** (the CLI, see below): main's `findIcon` (`main/projectIcon.ts`) searches the caller's folder (or the project's active pane folder): the cwd, then up to the repo root (`.git`, max 6 levels), then one level into the root's subfolders (children of `apps/`, `packages/`; skips `node_modules`, `target`, `dist`, `build`, …) for `favicon.*`, `public/`, `static/`, `app/icon.*`, `resources/icon.*`, `logo.*`, …; never the home folder or a drive root. Folders are listed once each (`readdir`), cheap over `\\wsl.localhost`. The renderer sets the icon and shows a 4 s notice over the calling pane (`store.paneNotice`).
  - Images: SVG ≤ 64 KB as-is (shown through `<img>`, so scripts never run), PNG/ICO/JPEG scaled to 32 px via `nativeImage`.
- **Settings** is a page over the terminal area (sidebar stays; picking a project, ✕ or Esc closes it), grouped cards, changes apply live. **Font** lists installed monospace families (`lib/fonts.ts`: Local Font Access API, filtered by equal glyph widths on a canvas). **Colors** (`settings.colors`: accent, background, sidebar, text; unset = default) are edited with a ui-sdk ColorPicker in a popover (`ColorField`). `shared/theme.ts` derives every other shade (panels, inputs, borders, muted text) by stepping from the background toward the text colour, so light themes work too; `App` sets the resulting CSS variables on `:root`, terminals take background/foreground, main colours the window and title bar. The active pane (when a project has several) gets a 2px accent underline on its header (an inset shadow in place of the header's bottom line), so nothing shifts when focus moves.
- **Controls** (`components/`): `Menu` (popup/context menus from a `MenuItem[]`, opened at an element or a point), `Select` (themed drop-down; a long list gets a search field; `row` snippet draws items, e.g. each font in its own face), `NumberInput` (− / + with wheel and arrow keys), `Switch`, and one shared tooltip (`Tooltips` in `App`, attached with `{@attach tip(text)}` from `lib/tooltip.ts` instead of `title=`). All are built on ui-sdk (D14) and styled with the tokens in `app.css` (`--radius`, `--control-h`, `--shadow-popup`...). Popups render in the browser top layer and set `-webkit-app-region: no-drag` so they stay clickable over the title bar.
- **Dialogs**: one app-level `ConfirmDialog` (`store.confirm`, ui-sdk AlertDialog) for destructive actions — deleting a project, closing a pane and quitting ask only when `pty:busy` reports a running command, background job or child process. Destructive dialogs focus Cancel.
- **SplitView**: recursive component over `PaneNode`, own lightweight divider drag (no library).
- **Terminal registry** (`lib/terminals.ts`): one xterm.js `Terminal` per pane, owned outside Svelte components and keyed by pane id. Components (`TerminalHost`) only move the terminal's DOM element in/out, so restructuring the split tree never restarts a shell. Awake projects stay mounted with `display: none` when hidden.
  - Addons: fit, search, web-links, serialize (for optional sleep snapshots), webgl.
  - **WebGL addon is attached only for panes in the visible project**; disposed when the project is hidden to stay under Chromium's ~16 WebGL context cap.
- Pane header: pane name (if any; edited in place, `store.renamingPaneId`), shell label, cwd, Split right / Split down / ⋯ menu (split with a chosen shell, Name this pane… / Rename…, find, **Restart “<command>”** when main knows the pane's command (`pty:command` → `pty:rerun`, same code as `latm restart`), restart shell, clear, close) / close.
- Splitting across Windows ↔ WSL translates the cwd (`C:\x` ↔ `/mnt/c/x`, `shared/cwd.ts`).

## IPC surface (keep small)

Renderer → main: `state:get`, `state:save(uiState)`, `update:get`, `update:check`, `update:install`, `pty:spawn(paneId, {shell, cwd, cols, rows})`, `pty:write(paneId, data)`, `pty:resize(paneId, cols, rows)`, `pty:kill(paneId)`, `pty:busy(paneIds)`, `pty:command(paneId)`, `pty:rerun(paneId)`, `shells:list` (incl. WSL distros, docker-desktop hidden), `project:pickIcon`, `project:pickFolder`, `app:quit`, `cli:ready`, `cli:reply(id, ok, data)`, `cli:pathGet`, `cli:pathSet(on)`.

UI preview without Electron: `pnpm exec vite build --config scripts/ui-preview/vite.config.mjs` builds the renderer with a mocked `window.lanterm` into `.tmp/ui-preview`; serve it statically and open `/?n=14` (`n` = project count, `busy` = panes report busy).

Clipboard goes through main (`clipboard:read`, `clipboard:write`) — no browser permission/focus issues. Paste: if the text has newlines and `pty:pasteMode` says the pane is PowerShell at its prompt (OSC 133 A/B) with Lanterm's paste chord bound (`OSC 1337;lanterm-paste=psreadline`), the renderer sends `pty:pasteNative`, which writes Ctrl+Shift+F12 (`ESC[24;6~`); `lanterm.ps1` binds that chord to PSReadLine `Paste`, which inserts the clipboard as one editable command. Otherwise `term.paste()` (bracketed paste when the app enabled it).

Main → renderer: `pty:data(paneId, chunk)`, `pty:exit(paneId, code)`, `pane:cwd(paneId, cwd)`, `project:slept(projectId)`, `update:status(status)`, `cli:request(id, op, args)`.

Channel names and the `window.lanterm` API type live in `src/shared/types.ts`.

## Packaging
- electron-builder, NSIS installer, x64. Asset name `Lanterm-Setup-<version>.exe` (no spaces — GitHub rewrites them, breaking `latest.yml`).
- **Releases**: `pnpm release <patch|minor|major|x.y.z>` (`scripts/release.mjs`) bumps `package.json` on a clean, pushed `main`, commits, tags `vX.Y.Z` and pushes. `.github/workflows/release.yml` (windows-latest) checks tag = version, typechecks, builds, creates a **draft** release with generated notes, uploads the installer + `.blockmap` + `latest.yml` (`electron-builder --publish always`, `releaseType: draft`), then publishes it — clients never see a release without `latest.yml`. `.github/workflows/ci.yml` typechecks and builds on every push/PR. `pnpm dist` never publishes.
- `conpty.dll` + `OpenConsole.exe` ship inside node-pty ≥ 1.1 (`prebuilds/win32-x64/conpty/`), so no separate download. node-pty must be `asarUnpack`ed.
- Renderer bundled to a single JS/CSS file; no runtime fetches.
