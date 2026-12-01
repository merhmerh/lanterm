# AGENTS.md

Guidance for coding agents working on **Lanterm**.

## What this is

Lanterm is a Windows desktop terminal app built for one workflow: many projects, each with its own split-pane layout, mixing Windows shells (PowerShell, cmd) and WSL shells, that is **always restored exactly as left** — with zero config files and zero memorized shortcuts. Everything is done by clicking.

Read these before changing anything non-trivial:

- [docs/spec.md](docs/spec.md) — what the app must do (the product spec)
- [docs/architecture.md](docs/architecture.md) — how it is built
- [docs/decisions.md](docs/decisions.md) — why (decision log; read before proposing a different stack)
- [docs/roadmap.md](docs/roadmap.md) — milestones and current status

## Stack (decided — do not swap without updating docs/decisions.md)

- **Electron** (main process, TypeScript)
- **Svelte 5 + Vite** for the renderer (plain Svelte, **not** SvelteKit)
- **xterm.js** with the WebGL addon (+ fit, search, web-links, serialize addons)
- **node-pty** using the bundled newer ConPTY (`useConptyDll`)
- **ui-sdk** (`@ui-sdk/svelte`, headless) for interactive controls: menus, dropdowns, number fields, switches, dialogs, tooltips
- One JSON state file in `%APPDATA%\lanterm\state.json`

## Where it builds and runs

- The repo lives at `D:\projects\lanterm` (`/mnt/d/projects/lanterm` from WSL).
- **Install, build and run from Windows (PowerShell), not WSL.** node-pty is a native module and must be compiled for Windows. Running `pnpm install` from WSL produces Linux binaries that will not load.
- Editing files from WSL is fine.

## Commands

```powershell
pnpm install       # Windows PowerShell only (node-pty native binary)
pnpm dev           # run in development (F12 toggles DevTools)
pnpm build         # production build -> out/
pnpm typecheck     # tsc (main/preload/shared) + svelte-check (renderer)
pnpm build:cli     # Go: cli/ -> resources/shell-integration/bin/latm.exe + lanterm.exe (also run by dev/build)
pnpm dist          # build (CLI required) + NSIS installer -> release/ (no native rebuild: node-pty/koffi are prebuilt N-API)
pnpm release patch # bump version, commit, tag vX.Y.Z, push -> GitHub Actions publishes the release (auto-update feed)
```

End-to-end check: `pnpm build`, then `node scripts/e2e-cdp.mjs <steps.mjs> <outDir>` launches the built app with a throwaway data dir (`LANTERM_DATA_DIR`) and drives it over CDP (`window.__lanterm` exposes the store and a pane text reader). Set `LANTERM_EXE=release\\win-unpacked\\Lanterm.exe` to test the packaged app. See the header of that script.

Package manager is **pnpm** (`.npmrc` sets `node-linker=hoisted` so electron-builder can package native deps; `package.json` `pnpm.onlyBuiltDependencies` allows the node-pty/koffi/electron install scripts). Add new native deps to that list.

Gotcha: the packaged app's main process shows a modal error dialog (looks like a hang) if a module is missing from the asar — check `electron-builder.yml` `files` exclusions when adding dependencies.

From WSL you can run any of these via `powershell.exe -NoProfile -Command "cd D:\projects\lanterm; pnpm typecheck"`.

Layout: `src/main` (Electron main), `src/preload` (contextBridge → `window.lanterm`), `src/renderer` (Svelte app), `src/shared` (types + IPC channel names shared by all three). Built with electron-vite. `cli/` is the `latm` command-line client (Go, no dependencies; talks to `src/main/cli` over a named pipe, see docs/decisions.md D17).

The CLI needs **Go** (https://go.dev/dl; `scripts/build-cli.mjs` also finds it in `%LOCALAPPDATA%\Programs\go`). Without Go, `pnpm dev` / `pnpm build` warn and skip it; `pnpm dist` and CI fail. From WSL it cross-compiles (`GOOS=windows` is set by the script). The built `.exe`s are gitignored. Keep `cli/pipe.go` `pipeName` in sync with `src/main/cli/pipeName.ts`, and every CLI command backed by a UI action (product rule 2).

## Non-negotiable product rules

1. **No config files for the user.** Every setting is reachable from the UI. Never add a feature that requires editing JSON/YAML.
2. **No required shortcuts.** Every action has a visible button or menu item. Shortcuts are optional extras.
3. **Layout always survives.** Save state on every change (debounced ~500 ms), written atomically (temp file + rename). Never lose the layout on crash, reboot or Windows update.
4. **Fast.** Window must be visible before shells spawn. Cold start target < 1 s; reopen from tray must feel instant. Keep the renderer bundle lean — no heavy UI libraries.
5. **Never kill work silently.** Idle-sleep only applies when the rules in docs/spec.md are all met.

## Engineering rules

- TypeScript strict mode everywhere.
- Main process owns: pty lifecycle, state file, tray, shell-integration injection, process-tree checks. Renderer owns: UI and xterm.js instances. Talk over typed IPC (see docs/architecture.md); keep the IPC surface small.
- Terminal output: batch pty data (~4–8 ms) before sending to the renderer. Never send per-byte.
- WebGL renderer only on panes of the visible project (WebView/Chromium caps WebGL contexts ~16). Hidden panes keep receiving data but don't render.
- Disable browser accelerator keys (F5, Ctrl+R, Ctrl+P, Ctrl+Shift+I, etc.) in production.
- Each pane's shell runs inside a Windows Job Object so closing a pane kills its whole process tree.
- Shell integration snippets (cwd via OSC 7, prompt/command marks via OSC 133) must support: PowerShell (5.1 and 7), cmd, bash, zsh, fish. Inject them automatically at spawn — never ask the user to edit their profile.
- Keep docs in sync: if behavior or architecture changes, update the relevant file in `docs/` in the same change.

## Conventions

- Small, focused modules. No framework beyond Svelte in the renderer.
- Prefer xterm.js official addons over custom code.
- Interactive controls come from ui-sdk through our wrappers in `components/` (`Menu`, `Select`, `NumberInput`, `Switch`, `ConfirmDialog`) — use those, don't hand-roll `role="menu"`/`listbox`/`dialog` markup or use native `<select>`. Docs ship in `node_modules/@ui-sdk/svelte/docs/llms.txt` (read the index, then only the component pages you need). Import per-component entries (`@ui-sdk/svelte/select`), style parts through their `render` snippet with our tokens; don't import `@ui-sdk/core/web.css`.
- Tooltips: `{@attach tip('…')}` from `lib/tooltip.ts`, not `title=`. It also names icon-only buttons. Only add one when it tells the user something they can't already see (an icon's meaning, a disabled reason, a shortcut); for text that may be cut off use `tip(text, clipped)`.
- UI icons: Lucide (ISC). Add one by editing `MAP` in `scripts/gen-icons.mjs` and running `node scripts/gen-icons.mjs` — never import the whole icon set into the renderer.
- App icon: our own drawing, `resources/icon.svg` + `resources/tray.svg` → PNGs via `node scripts/gen-icon.mjs` (Windows). No icon library.
- Name things after the domain: `Project`, `PaneNode` (split | leaf), `Pane`, `ShellKind`.
