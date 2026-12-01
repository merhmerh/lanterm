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

## Verified (automated, Windows 11 + WSL Ubuntu/fish)
- Cold start of the packaged app to visible window: ~250–480 ms. Reopen from tray: ~75 ms.
- Split/close/collapse keeps other shells alive; cwd inherited and translated Windows ↔ WSL.
- OSC 7/133 from PowerShell 5.1 & 7, cmd, bash, zsh, fish (exit codes and job counts included).
- Restore after restart: layout, shells, folders, sizes; missing folders fall back to home.
- Idle sleep refuses while a command runs; sleeps when idle; wake replays the last screen.
- Closing a pane kills detached child processes (Job Object), in dev and packaged builds.
