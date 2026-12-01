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
