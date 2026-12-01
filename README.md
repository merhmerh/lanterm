<p align="center">
  <img src="resources/icon.png" width="128" alt="Lanterm icon">
</p>

<h1 align="center">Lanterm</h1>

<p align="center">A Windows terminal for working across many projects.</p>

![Lanterm with one project split into PowerShell, cmd and WSL panes](docs/images/screenshot.png)

## Why

Working on several projects at once usually means several terminals per project, often a mix of
PowerShell, cmd and WSL. Rebuilding that setup after every restart gets old quickly.

Lanterm keeps a split layout per project and restores it as you left it. Splitting works like the
VS Code terminal panel: click a button, and the new pane opens in the same folder.

It's made for mouse people. Many terminals expect you to learn a set of key combinations to split,
switch and manage panes. Lanterm puts every action on a visible button or menu instead, so there
is nothing to remember. A few shortcuts exist, but you never need them.

## Features

- **Projects sidebar.** Each project has its own split layout.
- **Mixed shells.** PowerShell, Windows PowerShell, cmd and WSL distros side by side.
- **Splits keep the folder.** New panes start where you are, including between Windows and WSL.
- **Always restored.** Projects, splits, sizes, shells and folders are saved on every change.
- **No config files.** Every setting is in the UI.
- **No shortcuts required.** Every action is a button or menu item. Shortcuts are optional.
- **Tray.** Closing the window hides it to the tray with shells still running. Can start with
  Windows.
- **Light on resources.** Only the visible project starts its shells. Idle projects can sleep,
  but never while something is running.
- **Profiles untouched.** Folder and prompt tracking is added when a shell starts, without
  editing your shell profile.

Also included: copy and paste shortcuts, right-click copy/paste, safe multi-line paste in
PowerShell, clickable links, find, font and color settings, and a quick shell for one-off
commands.

## Limitations

- Restores the layout, not running programs. Quitting the app ends its shells; hiding to the tray
  doesn't.
- Windows only.
- No SSH connection manager, plugins or themes beyond the built-in settings.

## How it's made

Lanterm is a proudly vibe-coded project. The code was written with AI coding agents, with a human
touch on the UI.

## Install

Run `Lanterm Setup <version>.exe` from `release/` (build it with `pnpm dist`, see below).

## Develop

See [AGENTS.md](AGENTS.md) for commands and [docs/](docs/) for the spec, architecture and
decisions. Build and run from Windows PowerShell (node-pty must be the Windows binary).

## Credits

Icons: [Lucide](https://lucide.dev), ISC license.

## License

[MIT](LICENSE)
