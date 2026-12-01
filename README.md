# myterm

A Windows terminal for working across many projects. Each project has its own split layout mixing
PowerShell, cmd and WSL shells, and it is restored exactly as you left it — no config files, no
shortcuts to memorize.

- **Projects sidebar** — add, rename (double-click), reorder (drag or ⋯ menu), color, delete.
- **Quick shell** — a button above the project list opens a projectless terminal (with its own
  splits) for one-off commands.
- **Splits** — every pane has *Split right* / *Split down* buttons; the ⋯ menu splits with any
  shell (PowerShell, Windows PowerShell, cmd, each WSL distro). New splits open in the same folder,
  translated between `C:\…` and `/mnt/c/…` when switching between Windows and WSL.
- **Always restored** — projects, splits, sizes, shells and folders are saved on every change.
- **Tray** — ✕ hides to the tray with shells still running; *Quit* is in the tray menu and in
  Settings. Starts with Windows (toggle in Settings).
- **Lazy & idle-aware** — only the visible project starts its shells; hidden projects go to sleep
  (💤) only when every pane is idle at a prompt for 10 minutes with no jobs or child processes.
- **Basics** — Ctrl+Shift+C / Ctrl+Shift+V, Ctrl+C copies a selection,
  right-click copies or pastes; multi-line paste into PowerShell doesn't run until you press Enter, clickable links, find (⋯ → Find, or Ctrl+Shift+F), font settings.

Your shell profiles are never modified: cwd and prompt tracking are injected at spawn time.

## Install

Run `myterm Setup <version>.exe` from `release/` (build it with `pnpm dist`, see below).

## Develop

See [AGENTS.md](AGENTS.md) for commands and [docs/](docs/) for the spec, architecture and
decisions. Build and run from Windows PowerShell (node-pty must be the Windows binary).

## Credits

Icons: [Solar](https://solar-icons.dev) by 480 Design, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
