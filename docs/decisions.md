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

## D17. CLI (`latm`) over a per-user named pipe served by main; Go client exe
- **What:** `latm` (also `lanterm`) talks to the running app over `\\.\pipe\lanterm-<user>`: one JSON request, one JSON reply. Each pane's shell gets `LANTERM_PIPE` / `LANTERM_PANE` / `LANTERM_TOKEN` (shared with WSL through `WSLENV`); the token says which pane is calling. The client is a small Go exe; WSL runs the same exe through interop via an sh shim.
- **Considered:** an escape code written to the pane's output (the first `lanterm seticon`: no reply, no exit codes, and it only works from processes that write to the terminal, not from an agent's captured subprocess); localhost TCP (WSL2's default NAT networking can't reach Windows localhost); Windows AF_UNIX sockets (WSL2 can't connect across the VM); `Lanterm.exe` as a second instance (200 ms+ start, one-way); a Node client (Node may not be installed; `ELECTRON_RUN_AS_NODE` with Lanterm.exe is slow); Rust or C for the client (smaller exe, slower to write and build).
- **Why:** a pipe gives a reply channel and exit codes at ~15 ms per call; interop makes it reachable from WSL with no networking setup; the per-pane token identifies the caller and keeps programs outside Lanterm to read-only commands (plus `new` / `show`). Users whose agents always run in another app (e.g. T3 Code, an IDE) can lift that with one switch, "Let apps outside Lanterm control panes" (off by default). A per-agent approval prompt was rejected: agents start new sessions constantly and each would ask again. With the switch on, any local program running as the user can control panes; the setting says so. Go cross-compiles from WSL and is on GitHub's Windows runners.
- **Not done:** identifying a caller whose environment was stripped (e.g. by its Job Object membership): Node's pipe server doesn't expose the client's process id, and a claimed pid could be forged. Such callers count as outside Lanterm.
- **Cost:** a second toolchain (Go) for building; without it the app still builds and runs, just without `latm` (`pnpm dist` and CI require it). ~3 MB per exe copy in the installer.
- **Product rules:** the CLI is an extra. Each command maps to something in the UI (e.g. `latm restart` = pane menu **Restart “<command>”**), and interrupting a running command shows a notice over that pane rather than asking.

## D18. AI agents connect themselves (`latm setup-mcp`); Lanterm never edits agent configs
- **What:** the user asks their agent to run `latm setup-mcp`. It prints instructions for the agent: the agent's own `mcp add` command for `latm mcp`, the Claude Code hook, and the rules. The MCP server then hands the rules to the agent in every session as server instructions.
- **Considered:** Lanterm registering the server (and hook) in every agent it finds, behind a default-on switch — rejected as too intrusive (writes other apps' settings without being asked); a block added to the global `CLAUDE.md` / `AGENTS.md` (edits prose files the user owns); a line in each repo's AGENTS.md (needs every repo).
- **Why:** nothing outside Lanterm changes until the user asks for it, in words, to their own agent; the agent knows which agent it is and how its config works, and new agents work through the generic `mcpServers` entry.
- **Cost:** one sentence from the user per agent; sessions already open see the tools only after a restart.
