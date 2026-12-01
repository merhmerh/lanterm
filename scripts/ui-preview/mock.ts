// Browser-only stand-in for the Electron preload API so the renderer UI can be previewed and
// reviewed in a normal browser. Not part of the app build. ?n=<count> sets how many projects.
import type { AppState, LantermApi, ShellOption } from '@shared/types';

const n = Number(new URLSearchParams(location.search).get('n') ?? 3);
const names = ['My project', 'lanterm', 'api-server', 'website', 'infra', 'notes', 'scratch-ml', 'dotfiles', 'blog', 'mobile-app', 'data-pipeline', 'experiments', 'docs', 'game', 'billing'];
let seq = 0;
const leaf = (shell: AppState['settings']['defaultShell'], cwd: string) => {
  const id = `p${++seq}`;
  return { pane: { id, shell, cwd }, node: { kind: 'leaf' as const, id: `n${seq}`, pane: { id, shell, cwd } } };
};
const ps = { type: 'powershell', exe: 'pwsh' } as const;
const wsl = { type: 'wsl', distro: 'Ubuntu' } as const;
const projects: AppState['projects'] = [{ id: 'scratch', name: 'Quick shell', scratch: true, root: null, activePaneId: null }];
for (let i = 0; i < n; i++) {
  const a = leaf(ps, 'C:\\Users\\arvin\\' + (names[i] ?? `proj${i}`));
  if (i === 0) {
    const b = leaf(wsl, '/home/arvin/' + names[i]);
    projects.push({ id: `proj${i}`, name: names[i]!, root: { kind: 'split', id: 's0', dir: 'row', sizes: [0.5, 0.5], children: [a.node, b.node] }, activePaneId: a.pane.id });
  } else projects.push({ id: `proj${i}`, name: names[i] ?? `Project ${i + 1}`, color: i === 2 ? '#c678dd' : undefined, root: a.node, activePaneId: a.pane.id });
}
const state: AppState = {
  version: 1,
  projects,
  visibleProjectId: n > 0 ? 'proj0' : 'scratch',
  settings: { fontFamily: "'Cascadia Mono', Consolas, monospace", fontSize: 14, startWithWindows: false, autoUpdate: true, defaultShell: ps, sidebarWidth: 220, sidebarCollapsed: false },
  window: { width: 1200, height: 800, maximized: false },
};
const shells: ShellOption[] = [
  { label: 'PowerShell 7', shell: ps },
  { label: 'Command Prompt', shell: { type: 'cmd' } },
  { label: 'WSL: Ubuntu', shell: wsl },
];
const dataCbs: ((id: string, d: string) => void)[] = [];
const emit = (id: string, d: string) => dataCbs.forEach((cb) => cb(id, d));
const prompt = '\x1b[32m❯\x1b[0m ';
const api: LantermApi = {
  state: { get: async () => structuredClone(state), save: () => {} },
  shells: { list: async () => shells },
  pty: {
    spawn: async (id) => void setTimeout(() => emit(id, 'Mock shell (UI preview)\r\n' + prompt), 50),
    write: (id, d) => emit(id, d === '\r' ? '\r\n' + prompt : d === '\x7f' ? '\b \b' : d),
    resize: () => {},
    kill: () => {},
    pasteMode: async () => 'text',
    pasteNative: () => {},
    // ?busy=1 makes every pane look busy so the close confirmation can be reviewed.
    busy: async () => new URLSearchParams(location.search).has('busy'),
    command: async () => 'pnpm dev',
    rerun: () => {},
    onData: (cb) => (dataCbs.push(cb), () => {}),
    onExit: () => () => {},
  },
  pane: { onCwd: () => () => {} },
  cli: { onRequest: () => () => {}, reply: () => {}, ready: () => {}, pathGet: async () => false, pathSet: async (on) => on },
  project: { onSlept: () => () => {} },
  app: { quit: () => {} },
  update: {
    get: async () => ({ version: '0.0.0-preview', status: { state: 'none' as const, checkedAt: Date.now() } }),
    check: () => {},
    install: () => {},
    onStatus: () => () => {},
  },
  clipboard: { readText: async () => '', writeText: () => {} },
};
(window as unknown as { lanterm: LantermApi }).lanterm = api;

// Stand-in for the native window-controls overlay of the frameless Electron window.
document.documentElement.style.setProperty('--wco-right', '138px');
const wco = document.createElement('div');
wco.setAttribute('aria-hidden', 'true');
wco.style.cssText =
  'position:fixed;top:0;right:0;width:138px;height:34px;z-index:1000;display:flex;background:#252526;color:#ccc;font:13px Segoe UI,sans-serif;pointer-events:none';
wco.innerHTML = ['—', '☐', '✕'].map((c) => `<span style="flex:1;display:grid;place-items:center">${c}</span>`).join('');
document.body.appendChild(wco);
