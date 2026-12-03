# Lanterm — Product spec

## Problem

Existing Windows terminals don't fit a "many projects, mixed shells, always restored" workflow:

- **Windows Terminal** — splitting/duplicating relies on remembered shortcuts; no sidebar grouping of projects.
- **Wave Terminal** — too much config to save and maintain.
- **Tabby** — close, but no real project grouping and unreliable per-pane folder restore (especially WSL).

The model to emulate is the **VS Code terminal panel**: click to split, the split opens in the same folder, everything is visible in the UI.

## Example workflow

| Project | Panes |
|---|---|
| Project A | 2 panes, both Windows (PowerShell) |
| Project B | 3 panes, all WSL |
| Project C | 1 WSL pane + 1 Windows pane |

Close the app → reopen → every project has the same layout, same shells, same folders.

## Requirements

### Projects & layout
- A **sidebar** lists projects. Add, rename, reorder, delete from the UI.
- A project can show its **own icon** before its name instead of the color dot: **Set icon…** in the project menu picks an image file, or typing `latm set-icon` in one of its panes finds the project's favicon / app icon / logo (from that folder up to the repo root, and one level into subfolders like `ui/`). **Remove icon** goes back to the dot.
- **One project on screen at a time.** Clicking a project shows its layout.
- A **Quick shell** button sits above the project list: a projectless terminal for one-off work. It has its own split layout (restored like a project) but can't be renamed, reordered or deleted.
- Each project has its own **split layout** (a tree of horizontal/vertical splits), with draggable dividers.

### Panes
- Each pane has **Split right** and **Split down** buttons, and a close button.
- A new split opens in the **same working directory** as the pane it was split from.
- When splitting, the user can pick the shell: **PowerShell, cmd, or any installed WSL distro**. Default = same shell as the source pane.
- A pane's current folder is tracked live as the user `cd`s around.

### Restore
- **Restore = layout only**: projects, split tree, shell per pane, folder per pane, sizes, which project was visible.
- Running programs are **not** restored (accepted limitation — closing kills them).
- On app start, **only the visible project** spawns its shells. Other projects sleep (no visible marker) and spawn on first click.

### Idle sleep
A project is put to sleep (shells closed, layout and folders kept, shown as 💤) when **all** are true:
1. It is not the visible project.
2. Every pane is at an empty prompt (no foreground command running).
3. No pane has background jobs (WSL/bash/zsh/fish job count = 0) and no Windows shell has child processes.
4. No pane has produced output for **10 minutes**.

Clicking a sleeping project wakes it in the saved folders.

Optional (later): snapshot the last ~1000 lines of each pane on sleep and show them dimmed above the fresh prompt on wake.

### Window & tray
- Clicking **✕ hides to the tray**; shells keep running. Reopening is instant.
- Tray menu has a real **Quit** (saves state, kills shells).
- **Start with Windows** (hidden in tray) — toggle in settings, default on.

### Updates
- Settings → Updates shows the version and a **Check for updates** button; **Download updates automatically** (default on) checks every 6 h.
- A new version downloads in the background and installs **the next time Lanterm starts**, behind a small "Updating Lanterm to x.y.z" window, so a launch never looks dead. The layout survives as always.
- When an update is ready, the sidebar shows an update button and Settings offers **Restart now** (asks first if commands are running). The tray menu has **Restart to update** too.
- A failed install never blocks startup: after 30 s Lanterm starts normally and doesn't retry that download.

### Command line (`latm`, also `lanterm`)
For people and for AI coding agents running in a pane (e.g. "restart the dev server" restarts the pane that runs `pnpm dev` instead of starting a second one). An extra, never the only way: every command maps to something in the UI.
- Available in every pane (PowerShell, cmd, bash, zsh, fish, and a `wsl` typed inside a Windows pane). Readable tables by default, `--json` for scripts; exit codes 0 ok, 1 error, 2 not found / ambiguous, 3 Lanterm not running, 4 refused.
- Addressing is project first, then pane: `project:pane`. Each part is a short id (a unique prefix of the UUID, 4+ characters), a name, or for panes the command it runs or ran last (`web:"pnpm dev"`). Inside a pane, the project can be left out (this pane's project).
- Commands: `start`, `new [folder]` (project with one terminal there, named after the folder; alias `project-setup`), `list`, `show`, `rename`, `sleep`, `set-icon`, `panes`, `up <command>` (restart the pane running / named after the command, or split and start it in a new pane named after it — what agents use for dev servers), `restart [target]` (Ctrl+C the command and run it again; `--shell` restarts the shell), `stop`, `run <target> <command>`, `send <target> <text>`, `read [target]` (screen text; `--last-command`), `split`, `name`, `focus`, `notify`, `help`, `version`, and for agents `setup-mcp`, `mcp`, `hook`.
- Lanterm learns a pane's command line from shell integration (PowerShell, bash, zsh, fish); in cmd only commands typed by `latm run` are known. The pane menu offers the same as **Restart “<command>”**.
- Safety: interrupting a running command (`restart`, `stop`, `up`) happens without asking but shows a notice over that pane ("Restarted … (latm)"); `run` never types into a busy pane and `up` never touches a pane busy with a different command; nothing closes panes or deletes projects. CLI splits never take the keyboard. From outside a Lanterm pane (no pane token) only `start`, `new`, `list`, `show`, `focus`, `set-icon`, `panes`, `read` and `version` work, unless the user turns on Settings → Command line → "Let apps outside Lanterm control panes" (off by default; for AI agents in other apps). Then every command works, and the caller's folder picks the project (the one with a pane in that folder).
- **AI agents**: tell the agent to run `latm setup-mcp` (or `latm help --ai`). It prints steps the agent follows to connect itself: register Lanterm's MCP server (`latm mcp`; tools `up`, `restart`, `stop`, `read`, `panes`, …, plus the rule "never start a dev server yourself, use `up`"), and a Claude Code hook (`latm hook`) that blocks starting a second copy of a command another pane of the project runs. Lanterm itself never changes agent settings. Outside a Lanterm pane the MCP server only offers `list`, `panes`, `read` and the hook allows everything.
- Settings → Command line → **Make `latm` available in other terminals** adds its folder to the user PATH (and removes it again).

### Pane names
- A pane can have a name ("dev server"): **Name this pane… / Rename…** in its ⋯ menu (or double-click the name), shown first in its header, saved with the layout. Empty removes it. `latm` finds panes by name; panes `latm up` creates are named after their command.

### Adding projects
- **+ New** creates an empty project (rename in place). Its arrow offers **New project from folder…**: pick a folder, get a project named after it with one terminal there (WSL folders under `\\wsl.localhost\…` open in that distro). `latm new` does the same from a terminal.
- Commands that touch a sleeping project wake it quietly (the visible project doesn't change).

### Basics (must-have)
- Copy/paste: Ctrl+Shift+C / Ctrl+Shift+V (also Ctrl+V, Shift+Insert), right-click copies a selection or pastes, Ctrl+C copies when there is a selection (otherwise interrupts). Copied lines have trailing padding trimmed.
- Pasting multiple lines into PowerShell at its prompt must **not** run them: they land as one editable multi-line command (PSReadLine's own paste). Other shells use bracketed paste.
- Clickable links.
- Search in terminal output.
- Font family/size setting in the UI.
- Colors in the UI: accent, background, sidebar and text (picker with presets, per-color reset). Other shades follow from these.
- Browser accelerator keys disabled (F5 / Ctrl+R must reach the shell, not reload the app).
- Closing a pane kills its whole process tree.
- Correct at 125%/150% DPI and when moving between monitors with different scaling.

### Non-goals
- No config files the user edits.
- No restoring running processes / tmux-style persistence across quit.
- No SSH manager, no plugins, no themes marketplace.
- Not cross-platform (Windows only).

## Performance targets
- Window visible on cold start: < 1 s (target ~500 ms). Shells spawn after the window is shown.
- Reopen from tray: feels instant (< 100 ms).
- Heavy output (e.g. `npm install`, build logs) must not freeze the UI.
