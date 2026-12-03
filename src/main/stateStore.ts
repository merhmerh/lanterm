import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { isHex, THEME_DEFAULTS, type ThemeColors, type ThemeKey } from '@shared/theme';
import type { AppState, PaneNode, Project, Settings, ShellKind, UiState, WindowBounds } from '@shared/types';

const SAVE_DEBOUNCE_MS = 500;
const SIDEBAR_MIN = 160;
const SIDEBAR_MAX = 480;

function newId(): string {
  return crypto.randomUUID();
}

export function defaultShell(): ShellKind {
  return { type: 'powershell', exe: 'pwsh' };
}

function defaultSettings(): Settings {
  return {
    fontFamily: "'Cascadia Mono', Consolas, 'Courier New', monospace",
    fontSize: 14,
    startWithWindows: true,
    autoUpdate: true,
    outsideControl: false,
    defaultShell: defaultShell(),
    sidebarWidth: 220,
    sidebarCollapsed: false,
    colors: {},
  };
}

export const SCRATCH_NAME = 'Quick shell';

export function scratchProject(shell: ShellKind = defaultShell()): Project {
  const paneId = newId();
  return {
    id: newId(),
    name: SCRATCH_NAME,
    scratch: true,
    root: { kind: 'leaf', id: newId(), pane: { id: paneId, shell, cwd: '' } },
    activePaneId: paneId,
  };
}

export function defaultState(): AppState {
  const paneId = newId();
  const project: Project = {
    id: newId(),
    name: 'My project',
    root: { kind: 'leaf', id: newId(), pane: { id: paneId, shell: defaultShell(), cwd: '' } },
    activePaneId: paneId,
  };
  return {
    version: 1,
    projects: [scratchProject(), project],
    visibleProjectId: project.id,
    settings: defaultSettings(),
    window: { width: 1200, height: 800, maximized: false },
  };
}

// ---- validation: never trust the file; repair what we can, drop what we can't ----

function validColors(v: unknown): ThemeColors {
  const out: ThemeColors = {};
  if (!isObj(v)) return out;
  for (const k of Object.keys(THEME_DEFAULTS) as ThemeKey[]) if (isHex(v[k])) out[k] = v[k];
  return out;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validShell(v: unknown): ShellKind | null {
  if (!isObj(v)) return null;
  if (v['type'] === 'powershell') return { type: 'powershell', exe: v['exe'] === 'powershell' ? 'powershell' : 'pwsh' };
  if (v['type'] === 'cmd') return { type: 'cmd' };
  if (v['type'] === 'wsl' && typeof v['distro'] === 'string' && v['distro']) return { type: 'wsl', distro: v['distro'] };
  return null;
}

/** A user-picked icon: a small image data URL (main makes them; ~32 px PNG or an SVG ≤ 64 KB). */
function validIcon(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith('data:image/') && v.length <= 100_000;
}

const PANE_NAME_MAX = 60;

function validNode(v: unknown): PaneNode | null {
  if (!isObj(v) || typeof v['id'] !== 'string') return null;
  if (v['kind'] === 'leaf') {
    const p = v['pane'];
    if (!isObj(p) || typeof p['id'] !== 'string') return null;
    const shell = validShell(p['shell']);
    if (!shell) return null;
    const name = typeof p['name'] === 'string' ? p['name'].trim().slice(0, PANE_NAME_MAX) : '';
    const pane = { id: p['id'], shell, cwd: typeof p['cwd'] === 'string' ? p['cwd'] : '', ...(name ? { name } : {}) };
    return { kind: 'leaf', id: v['id'], pane };
  }
  if (v['kind'] === 'split' && Array.isArray(v['children'])) {
    const children = v['children'].map(validNode).filter((c): c is PaneNode => c !== null);
    if (children.length === 0) return null;
    if (children.length === 1) return children[0]!;
    const dir = v['dir'] === 'column' ? 'column' : 'row';
    let sizes = Array.isArray(v['sizes']) ? v['sizes'].filter((s): s is number => typeof s === 'number' && s > 0) : [];
    if (sizes.length !== children.length) sizes = children.map(() => 1 / children.length);
    const total = sizes.reduce((a, b) => a + b, 0);
    return { kind: 'split', id: v['id'], dir, sizes: sizes.map((s) => s / total), children };
  }
  return null;
}

function firstPaneId(node: PaneNode | null): string | null {
  if (!node) return null;
  return node.kind === 'leaf' ? node.pane.id : firstPaneId(node.children[0] ?? null);
}

function hasPane(node: PaneNode | null, id: string): boolean {
  if (!node) return false;
  return node.kind === 'leaf' ? node.pane.id === id : node.children.some((c) => hasPane(c, id));
}

export function validateState(raw: unknown): AppState | null {
  if (!isObj(raw) || !Array.isArray(raw['projects'])) return null;
  const projects: Project[] = [];
  for (const p of raw['projects']) {
    if (!isObj(p) || typeof p['id'] !== 'string') continue;
    const root = p['root'] === null ? null : validNode(p['root']);
    const active = typeof p['activePaneId'] === 'string' && hasPane(root, p['activePaneId']) ? p['activePaneId'] : firstPaneId(root);
    projects.push({
      id: p['id'],
      name: typeof p['name'] === 'string' && p['name'].trim() ? p['name'] : 'Project',
      ...(typeof p['color'] === 'string' ? { color: p['color'] } : {}),
      ...(validIcon(p['icon']) ? { icon: p['icon'] } : {}),
      root,
      activePaneId: active,
      ...(p['scratch'] === true ? { scratch: true as const } : {}),
    });
  }
  const s = isObj(raw['settings']) ? raw['settings'] : {};
  const d = defaultSettings();
  const settings: Settings = {
    fontFamily: typeof s['fontFamily'] === 'string' && s['fontFamily'].trim() ? s['fontFamily'] : d.fontFamily,
    fontSize: typeof s['fontSize'] === 'number' && s['fontSize'] >= 6 && s['fontSize'] <= 72 ? s['fontSize'] : d.fontSize,
    startWithWindows: typeof s['startWithWindows'] === 'boolean' ? s['startWithWindows'] : d.startWithWindows,
    autoUpdate: typeof s['autoUpdate'] === 'boolean' ? s['autoUpdate'] : d.autoUpdate,
    outsideControl: typeof s['outsideControl'] === 'boolean' ? s['outsideControl'] : d.outsideControl,
    defaultShell: validShell(s['defaultShell']) ?? d.defaultShell,
    sidebarWidth:
      typeof s['sidebarWidth'] === 'number' && Number.isFinite(s['sidebarWidth'])
        ? Math.round(Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, s['sidebarWidth'])))
        : d.sidebarWidth,
    sidebarCollapsed: typeof s['sidebarCollapsed'] === 'boolean' ? s['sidebarCollapsed'] : d.sidebarCollapsed,
    colors: validColors(s['colors']),
  };
  const w = isObj(raw['window']) ? raw['window'] : {};
  const num = (k: string) => (typeof w[k] === 'number' && Number.isFinite(w[k]) ? Math.round(w[k] as number) : undefined);
  const window: WindowBounds = {
    width: Math.max(400, num('width') ?? 1200),
    height: Math.max(300, num('height') ?? 800),
    maximized: w['maximized'] === true,
  };
  const x = num('x');
  const y = num('y');
  if (x !== undefined && y !== undefined) {
    window.x = x;
    window.y = y;
  }
  // Exactly one Quick shell, kept first.
  const scratches = projects.filter((p) => p.scratch);
  const others = projects.filter((p) => !p.scratch);
  const scratch = scratches[0] ?? scratchProject(settings.defaultShell);
  scratch.name = SCRATCH_NAME;
  delete scratch.color;
  delete scratch.icon;
  projects.splice(0, projects.length, scratch, ...others);
  const vis = raw['visibleProjectId'];
  return {
    version: 1,
    projects,
    visibleProjectId: typeof vis === 'string' && projects.some((p) => p.id === vis) ? vis : (projects[0]?.id ?? null),
    settings,
    window,
  };
}

// ---- store ----

export class StateStore {
  private state: AppState;
  private timer: NodeJS.Timeout | null = null;
  private readonly file: string;

  constructor(private dir: string) {
    this.file = join(dir, 'state.json');
    this.state = this.load();
  }

  get(): AppState {
    return this.state;
  }

  setUi(ui: UiState): void {
    const next = validateState({ ...ui, window: this.state.window });
    if (!next) return;
    this.state = next;
    this.scheduleSave();
  }

  setWindow(bounds: WindowBounds): void {
    this.state = { ...this.state, window: bounds };
    this.scheduleSave();
  }

  /** Write immediately (used on quit / session end). */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.write();
  }

  private scheduleSave(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.write();
    }, SAVE_DEBOUNCE_MS);
  }

  private load(): AppState {
    for (const f of [this.file, this.file + '.bak']) {
      try {
        if (!existsSync(f)) continue;
        const parsed = validateState(JSON.parse(readFileSync(f, 'utf8')));
        if (parsed) return parsed;
      } catch (err) {
        console.error(`[state] could not read ${f}`, err);
      }
    }
    return defaultState();
  }

  /** Atomic: write temp file, fsync, keep previous as .bak, rename over. */
  private write(): void {
    const tmp = this.file + '.tmp';
    try {
      mkdirSync(this.dir, { recursive: true });
      const fd = openSync(tmp, 'w');
      try {
        writeSync(fd, JSON.stringify(this.state, null, 2));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      if (existsSync(this.file)) {
        try {
          copyFileSync(this.file, this.file + '.bak');
        } catch {
          // A missing backup is not fatal.
        }
      }
      for (let attempt = 0; ; attempt++) {
        try {
          renameSync(tmp, this.file);
          break;
        } catch (err) {
          // Antivirus / indexers can briefly lock the target on Windows.
          if (attempt >= 4) throw err;
          const until = Date.now() + 20 * (attempt + 1);
          while (Date.now() < until) {
            /* short spin before retry */
          }
        }
      }
    } catch (err) {
      console.error('[state] save failed', err);
    }
  }
}
