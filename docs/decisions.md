# Lanterm — Decision log

Newest at the bottom. Each entry: decision, alternatives, why.

## D1. Build our own instead of using an existing terminal
- **Considered:** Windows Terminal, Tabby, Wave Terminal.
- **Why:** None combine a project sidebar, per-project mixed Windows/WSL split layouts, reliable per-pane folder restore, and a zero-config, click-only UI.

## D2. Compose from libraries, don't fork a terminal
- **Considered:** forking/plugin for Tabby (Angular, large), Hyper (abandoned), Windows Terminal (C++), WezTerm (Rust + Lua config).
- **Why:** We only want to own the layout/UI. xterm.js + a pty library is exactly what VS Code's terminal panel is built from, and keeps the codebase small and understandable.

## D3. No tmux
- **Why:** tmux only runs inside WSL, so Windows panes can't use it. Its main benefit (keeping processes alive) doesn't survive WSL shutdown or reboot anyway. Layout persistence is just a JSON file.

## D4. Electron over Tauri
- **Tauri pros:** ~2× faster cold start, ~½ memory, ~10 MB install.
- **Electron pros:** node-pty + xterm.js is VS Code's exact, battle-tested Windows terminal stack; built-in `useConptyDll`; one language (TS); pinned Chromium (WebView2 changes under you); trivial accelerator blocking.
- **Why Electron:** With tray mode + start-with-Windows, cold start is rare and hidden, and Electron cold start (~500–900 ms) is within the accepted < 1 s budget. Windows terminal quality was the stated top priority, which favors Electron. Svelte UI + xterm code would port to Tauri if ever needed.

## D5. node-pty with bundled newer ConPTY
- **Why:** The inbox Windows ConPTY has resize/escape-sequence bugs; Windows Terminal ships its own newer `conpty.dll` + `OpenConsole.exe`. node-pty supports using it directly.

## D6. Svelte 5 + Vite, not React, not SvelteKit
- **Why:** Smallest runtime, lean bundle. SvelteKit's routing/prerendering are pointless in a desktop app that loads from disk.

## D7. Tray-resident, ✕ hides
- **Why:** Gives instant reopen (< 100 ms), which no web-based shell can achieve cold. Real Quit lives in the tray menu.

## D8. Lazy project start + 10-minute idle sleep
- **Why:** Restoring 10+ WSL shells at once is slow (WSL cold start 1–3 s) and wasteful. Only the visible project spawns; others spawn on click. Idle projects sleep only when provably idle (at prompt, no jobs, no child processes, no output for 10 min) so work is never killed silently.

## D9. Shell integration via OSC 7 + OSC 133, auto-injected
- **Why:** Windows can't reliably read another process's cwd (and can't see inside WSL at all). Having the shell report cwd and prompt/command state is how VS Code solves it. Must cover PowerShell, cmd, bash, zsh, fish (the user's WSL login shell is fish).

## D10. Job Objects via koffi FFI
- **Considered:** a custom native addon, `taskkill /T` on close.
- **Why:** koffi is prebuilt N-API (no compiler needed), works in Electron, and gives real kill-on-close jobs: trees die even if Lanterm crashes, and the job's process count doubles as the "no child processes" idle check. `taskkill` can't do either.

## D11. Renderer owns the UI state; main owns the file
- **Why:** Layout edits happen in the renderer; cwd updates arrive from main as events and are applied in the renderer. Sending the whole (small) `UiState` on every change, debounced in main, means one writer per field and no patch/merge protocol.

## D13. Pre-warmed spare PowerShell instead of faster spawning
- **Why:** PowerShell itself needs 150–180 ms (.NET startup) before any profile, and real profiles push it to 0.5 s+ (more on cold disk cache). That can't be optimized from outside the process, so Lanterm hides it: a spare with the profile already loaded is adopted by the next PowerShell pane. Cost: one idle PowerShell process (~60–80 MB) per flavour in use.

## D12. Terminals live outside Svelte components
- **Why:** Splitting a pane moves its leaf into a new split node, which remounts the component. Keeping `Terminal` instances in a registry keyed by pane id means a remount just re-parents a DOM node; shells are never restarted by layout changes.

## D14. ui-sdk for interactive controls (menus, dropdowns, dialogs, tooltips)
- **What:** `@ui-sdk/svelte` (headless: behavior, keyboard, focus, ARIA, top-layer popups; no styles) under our own generic components: `Menu`, `Select`, `NumberInput`, `Switch`, `ConfirmDialog`, `Tooltips` + `lib/tooltip.ts`. Styled with our own tokens in `app.css`; its optional `web.css` is not used.
- **Why:** Native `<select>` lists and `title` tooltips are drawn by Windows and ignore the app's theme; hand-rolled menus/dialogs kept re-implementing focus, arrow keys, typeahead, flipping and dismissal. A headless library gives those for free without a look to fight.
- **Cost:** ~270 KB minified (~93 KB gzip) added to the renderer bundle for menus, select, number field, switch, alert dialog and tooltip; the color picker + popover (Settings → Colors) add ~95 KB more unminified. Import only per-component entries (`@ui-sdk/svelte/menu`), never the package root.

## D16. Updates: GitHub Releases + electron-updater, installed on next launch
- **What:** CI builds and publishes on a version tag; the app downloads new versions in the background and installs them at the next start behind a small "Updating…" window (or on "Restart now").
- **Considered:** installing on quit (`autoInstallOnAppQuit`) — invisible, and Lanterm is rarely quit (it lives in the tray and starts with Windows); prompting mid-session — interrupts work. A silent install at launch with nothing on screen looks like the app failed to open, hence the splash.
- **Why:** GitHub Releases is free hosting with no server; electron-updater is the standard for electron-builder NSIS builds. Installing at launch is the one moment no shell is running yet, so nothing is killed.
- **Cost:** the installer is unsigned, so Windows SmartScreen may warn on the first manual install (updates run silently and aren't affected). For a few seconds between the splash closing and the new version opening, nothing is on screen.

## D15. Renamed from myterm to Lanterm
- **What:** Product name `Lanterm`; identifiers, package name, data folder and file names `lanterm`; env vars `LANTERM_*` (was `MYTERM_*`); preload global `window.lanterm`; appId / AppUserModelId `dev.lanterm.app`; shell-integration scripts `lanterm.ps1` / `lanterm-spare.ps1` and OSC 1337 payloads `lanterm-*`.
- **Data:** state moves from `%APPDATA%\myterm` to `%APPDATA%\lanterm`. On first start the old `state.json` (+ `.bak`) is copied over if the new folder has none (see architecture.md → StateStore), so layouts survive the rename. The old folder is left in place.
- **Cost:** the new appId makes the installer treat Lanterm as a different app, so an existing myterm install isn't upgraded in place and has to be uninstalled separately.
