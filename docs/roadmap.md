# myterm — Roadmap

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
- ☐ DPI / multi-monitor checks
- ☐ Installer (electron-builder, NSIS)
- ☑ Optional: scrollback snapshot on sleep
