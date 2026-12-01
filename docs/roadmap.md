# Lanterm — Roadmap

Status legend: ☐ todo · ◐ in progress · ☑ done

## M0 — Docs & scaffold
- ☑ AGENTS.md + docs (spec, architecture, decisions, roadmap)
- ☑ Scaffold Electron + Svelte 5 + Vite + TypeScript (strict)
- ☑ Add node-pty, verify it builds on Windows; bundle newer ConPTY
- ☑ Fill in real commands in AGENTS.md

## M1 — One pane works
- ☑ Single xterm.js pane (WebGL) connected to PowerShell via node-pty
- ☑ Batched output IPC, resize, fit
- ☑ Browser accelerators blocked; copy/paste basics

## M2 — Splits & shells
- ☑ PaneNode split tree with draggable dividers
- ☑ Split right / Split down / close buttons
- ☑ Shell picker: PowerShell, cmd, WSL distros (auto-detected)
- ☑ Job Objects: closing a pane kills its process tree

## M3 — Projects & persistence
- ☑ Sidebar: add / rename / delete / reorder projects
- ☑ StateStore: debounced atomic save, restore on start
- ☑ Lazy spawn: only visible project starts; others 💤 until clicked
- ☑ WebGL only for visible project

## M4 — Shell integration
- ☑ OSC 7 cwd + OSC 133 marks for PowerShell, cmd, bash, zsh, fish
- ☑ Splits open in source pane's cwd; cwd persisted
- ☑ Background job count reporting

## M5 — Tray & idle
- ☑ ✕ hides to tray, tray Show/Quit, single instance
- ☑ Start with Windows (hidden)
- ☑ IdleMonitor: 10-minute sleep rules

## M6 — Polish
- ☑ Search, clickable links, font settings UI
- ◐ DPI / multi-monitor checks — re-fit on devicePixelRatio change and off-screen bounds recovery are implemented; needs a manual check on real mixed-DPI monitors
- ☑ Installer (electron-builder, NSIS) — `pnpm dist` → `release/Lanterm Setup <version>.exe` (unsigned)
- ☑ Optional: scrollback snapshot on sleep

## M7 — Releases & updates
- ☑ GitHub Actions: CI (typecheck + build) and tag-triggered release (draft → upload → publish)
- ☑ `pnpm release` helper
- ☑ electron-updater: manual check, background download, install on next launch with an "Updating…" window, Restart now
- ☐ First real update verified end to end (install an older release, publish a newer one)
- ☐ Code signing (removes the SmartScreen warning on first install)

## M8 — Command line (`latm`) for people and AI agents
- ☑ M8a: named-pipe server + per-pane tokens (incl. spare PowerShells), Go client + WSL shims, command-line tracking (`lanterm-cmd`), `start`, `new`, `list`, `show`, `rename`, `sleep`, `set-icon`, `panes`, `restart`, `run`, `version`, `help`; pane menu **Restart “<command>”**
- ☑ M8b: pane names (**Name this pane… / Rename…** in the pane menu, shown in the header, saved), `up` (restart the pane running `<cmd>`, or split and start it), `stop`, `send`, `read`, `split`, `name`, `focus`, `notify`; Settings switch **Make latm available in other terminals** (adds the bin folder to the user PATH); **New project from folder…**
- ☑ M8c: `latm mcp` (MCP server over stdio, rules as server instructions), `latm setup-mcp` / `latm help --ai` (the agent connects itself; Lanterm writes no agent config, D18), optional Claude Code hook `latm hook` that blocks a second copy of a command another pane runs
- ☐ Check `latm setup-mcp` with real agents (Claude Code, Codex, Gemini CLI), incl. from WSL
- ☐ Later: `wait --for <regex>`, `close` (asks in the UI when busy), `delete`, remembering the last command across restarts

## Verified (automated, Windows 11 + WSL Ubuntu/fish)
- Cold start of the packaged app to visible window: ~250–480 ms. Reopen from tray: ~75 ms.
- Split/close/collapse keeps other shells alive; cwd inherited and translated Windows ↔ WSL.
- OSC 7/133 from PowerShell 5.1 & 7, cmd, bash, zsh, fish (exit codes and job counts included).
- Restore after restart: layout, shells, folders, sizes; missing folders fall back to home.
- Idle sleep refuses while a command runs; sleeps when idle; wake replays the last screen.
- Closing a pane kills detached child processes (Job Object), in dev and packaged builds.
- `latm` (~15 ms per call from Windows): `new` / `list` / `panes` from outside Lanterm, restart-from-outside refused; from inside panes `restart` re-runs a running dev server in PowerShell and in cmd through a `.cmd` shim (answers "Terminate batch job"), re-runs fish's last command in WSL, refuses its own pane and busy panes for `run`; `set-icon`; `new <folder> --no-show -- <cmd>` starts the command without switching projects. `up` creates a named pane without taking the keyboard, then restarts it (running, idle, by `--name`), and a different command gets its own pane; `read --last-command` shows only the current run; `stop`, `name`, `split -- cmd`, `send --enter`, `notify`, `focus` (from outside); `send` from outside refused. The PATH switch's script keeps REG_EXPAND_SZ and dedupes (tested on a scratch key). MCP (driven from a pane over stdin): `initialize` carries the rules, 11 tools inside a pane and 3 outside, `up` creates the named pane, `read` returns the running command's output, errors come back as `isError`; `setup-mcp` prints the claude command with the exe path; the hook blocks `cd web && node tick.js > out.log 2>&1 &` when another pane runs `node tick.js`, allows other commands, and allows everything outside a pane.
