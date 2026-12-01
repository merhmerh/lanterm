import type { Pane, Project, ShellKind, ShellOption, SplitDir, UiState } from '@shared/types';
import { translateCwd } from '@shared/cwd';
import { allPanes, findPane, leafOf, newId, removePane, splitPane } from './tree';
import * as terminals from './terminals';

interface Store {
  /** Persisted UI state (null until loaded from main). */
  ui: UiState | null;
  shells: ShellOption[];
  /** Projects whose shells are running (or should be). Others are sleeping. */
  awake: Record<string, boolean>;
  /** A short message shown over a pane for a few seconds (e.g. "Restarted by latm"). */
  paneNotice: Record<string, string>;
  /** Exit code of panes whose shell has exited. */
  exited: Record<string, number>;
  searchPaneId: string | null;
  settingsOpen: boolean;
  renamingProjectId: string | null;
  /** Pane whose name is being edited in its header. */
  renamingPaneId: string | null;
  /** The one open confirmation dialog (rendered by App). */
  confirm: ConfirmRequest | null;
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onconfirm: () => void;
  /** Called when the dialog closes either way. */
  onclose?: () => void;
}

export const store: Store = $state({
  ui: null,
  shells: [],
  awake: {},
  exited: {},
  paneNotice: {},
  searchPaneId: null,
  settingsOpen: false,
  renamingProjectId: null,
  renamingPaneId: null,
  confirm: null,
});

export function askConfirm(req: ConfirmRequest): void {
  store.confirm?.onclose?.();
  store.confirm = req;
}

export function closeConfirm(): void {
  const c = store.confirm;
  store.confirm = null;
  c?.onclose?.();
}

export function ui(): UiState {
  if (!store.ui) throw new Error('state not loaded');
  return store.ui;
}

export function projectById(id: string | null): Project | undefined {
  return store.ui?.projects.find((p) => p.id === id);
}

/** User projects (everything except the built-in Quick shell). */
export function userProjects(): Project[] {
  return store.ui?.projects.filter((p) => !p.scratch) ?? [];
}

export function scratchProject(): Project | undefined {
  return store.ui?.projects.find((p) => p.scratch);
}

export function visibleProject(): Project | undefined {
  return projectById(store.ui?.visibleProjectId ?? null);
}

export async function init(): Promise<void> {
  const state = await window.lanterm.state.get();
  const { window: _w, ...rest } = state;
  store.ui = rest;
  if (rest.visibleProjectId) store.awake[rest.visibleProjectId] = true;

  window.lanterm.pane.onCwd((paneId, cwd) => {
    for (const p of store.ui?.projects ?? []) {
      const f = findPane(p.root, paneId);
      if (f) {
        if (f.node.pane.cwd !== cwd) f.node.pane.cwd = cwd;
        return;
      }
    }
  });
  window.lanterm.project.onSlept((projectId) => sleepProject(projectId, false));
  void window.lanterm.shells.list().then((s) => (store.shells = s));
}

const noticeTimers = new Map<string, ReturnType<typeof setTimeout>>();
export function notify(paneId: string, text: string): void {
  store.paneNotice[paneId] = text;
  clearTimeout(noticeTimers.get(paneId));
  noticeTimers.set(paneId, setTimeout(() => delete store.paneNotice[paneId], 4000));
}

// ---- projects ----

export function showProject(id: string): void {
  const u = ui();
  if (!u.projects.some((p) => p.id === id)) return;
  u.visibleProjectId = id;
  store.awake[id] = true;
  store.settingsOpen = false;
}

export function addProject(): void {
  const u = ui();
  const pane: Pane = { id: newId(), shell: $state.snapshot(u.settings.defaultShell) as ShellKind, cwd: '' };
  let n = userProjects().length + 1;
  while (u.projects.some((p) => p.name === `Project ${n}`)) n++;
  const project: Project = { id: newId(), name: `Project ${n}`, root: leafOf(pane), activePaneId: pane.id };
  u.projects.push(project);
  showProject(project.id);
  store.renamingProjectId = project.id;
}

/**
 * A project with one terminal in `cwd` ("New project from folder…", `latm new`).
 * `show` switches to it; otherwise `wake` starts its shell in the background.
 */
export function addProjectAt(name: string, shell: ShellKind, cwd: string, opts: { show: boolean; wake?: boolean }): { project: Project; pane: Pane } {
  const pane: Pane = { id: newId(), shell, cwd };
  const project: Project = { id: newId(), name: name.trim() || 'Project', root: leafOf(pane), activePaneId: pane.id };
  ui().projects.push(project);
  if (opts.show) showProject(project.id);
  else if (opts.wake) store.awake[project.id] = true;
  return { project, pane };
}

/** "New project from folder…": pick a folder, open a project with a terminal there. */
export async function addProjectFromFolder(): Promise<void> {
  const picked = await window.lanterm.project.pickFolder();
  if (!picked) return;
  const shell = picked.shell ?? ($state.snapshot(ui().settings.defaultShell) as ShellKind);
  addProjectAt(picked.name, shell, picked.shell ? picked.cwd : translateCwd(picked.cwd, { type: 'cmd' }, shell) || picked.cwd, { show: true });
}

export function renameProject(id: string, name: string): void {
  const p = projectById(id);
  if (p?.scratch) return;
  const trimmed = name.trim();
  if (p && trimmed) p.name = trimmed;
}

export function setProjectColor(id: string, color: string | undefined): void {
  const p = projectById(id);
  if (!p) return;
  if (color) p.color = color;
  else delete p.color;
}

/** Sets (data URL) or removes (undefined) a project's icon. */
export function setProjectIcon(id: string, icon: string | undefined): void {
  const p = projectById(id);
  if (!p) return;
  if (icon === undefined) delete p.icon;
  else p.icon = icon;
}

/** "Set icon…": the user picks an image file, starting in the project's folder. */
export async function pickProjectIcon(p: Project): Promise<void> {
  const folders = allPanes(p.root)
    .filter((x) => x.cwd)
    .map((x) => ({ shell: $state.snapshot(x.shell) as ShellKind, cwd: x.cwd }));
  const icon = await window.lanterm.project.pickIcon(folders);
  if (icon) setProjectIcon(p.id, icon);
}

/** Moves a user project to `toIndex` within the user-project list (Quick shell stays first). */
export function moveProject(id: string, toIndex: number): void {
  const u = ui();
  const list = u.projects.filter((p) => !p.scratch);
  const from = list.findIndex((p) => p.id === id);
  if (from < 0) return;
  const to = Math.max(0, Math.min(list.length - 1, toIndex));
  if (from === to) return;
  const [p] = list.splice(from, 1);
  list.splice(to, 0, p!);
  u.projects.splice(0, u.projects.length, ...u.projects.filter((x) => x.scratch), ...list);
}

export function deleteProject(id: string): void {
  const u = ui();
  const idx = u.projects.findIndex((p) => p.id === id);
  if (idx < 0 || u.projects[idx]!.scratch) return;
  for (const pane of allPanes(u.projects[idx]!.root)) terminals.dispose(pane.id, { kill: true });
  u.projects.splice(idx, 1);
  delete store.awake[id];
  if (u.visibleProjectId === id) {
    const rest = u.projects.filter((p) => !p.scratch);
    const next = rest[Math.min(idx - 1, rest.length - 1)] ?? u.projects.find((p) => p.scratch);
    u.visibleProjectId = next?.id ?? null;
    if (next) store.awake[next.id] = true;
  }
}

/** Stops a project's shells, keeping layout and folders. */
export function sleepProject(id: string, kill = true): void {
  const p = projectById(id);
  if (!p) return;
  for (const pane of allPanes(p.root)) {
    terminals.dispose(pane.id, { kill, snapshot: true });
    delete store.exited[pane.id];
  }
  store.awake[id] = false;
}

// ---- panes ----

export function setActivePane(project: Project, paneId: string): void {
  if (project.activePaneId !== paneId) project.activePaneId = paneId;
}

/**
 * Splits `source`; the new pane opens in the same folder (translated across Windows ↔ WSL).
 * `focus: false` (CLI) keeps the active pane, so the keyboard stays where the user is typing.
 */
export function split(project: Project, source: Pane, dir: SplitDir, shell?: ShellKind, opts: { name?: string; focus?: boolean } = {}): Pane {
  const target = shell ?? source.shell;
  const pane: Pane = { id: newId(), shell: $state.snapshot(target) as ShellKind, cwd: translateCwd(source.cwd, source.shell, target) };
  if (opts.name) pane.name = opts.name;
  const active = project.activePaneId;
  splitPane(project, source.id, dir, pane);
  if (opts.focus === false) project.activePaneId = active;
  return pane;
}

/** Names a pane (shown in its header; `latm` finds it by name). Empty clears it. */
export function setPaneName(paneId: string, name: string): void {
  const pane = paneById(paneId);
  if (!pane) return;
  const n = name.trim().slice(0, 60);
  if (n) pane.name = n;
  else delete pane.name;
}

export function closePane(project: Project, paneId: string): void {
  terminals.dispose(paneId, { kill: true });
  delete store.exited[paneId];
  if (store.searchPaneId === paneId) store.searchPaneId = null;
  removePane(project, paneId);
}

/** Closes a pane, asking first if a command is still running in it. */
export async function requestClosePane(project: Project, paneId: string): Promise<void> {
  if (!store.exited[paneId] && (await window.lanterm.pty.busy([paneId]))) {
    askConfirm({
      title: 'Close this terminal?',
      message: 'A command is still running in this pane. Closing it will stop the command.',
      confirmLabel: 'Close terminal',
      danger: true,
      onconfirm: () => closePane(project, paneId),
    });
  } else closePane(project, paneId);
}

/**
 * Deletes a project. Choosing Delete in its menu is deliberate enough, so it only asks when a
 * command is still running in one of its terminals (never kill work silently).
 */
export async function requestDeleteProject(project: Project, onclose?: () => void): Promise<void> {
  const panes = allPanes(project.root);
  const busy = !!store.awake[project.id] && panes.length > 0 && (await window.lanterm.pty.busy(panes.map((p) => p.id)));
  if (!busy) {
    deleteProject(project.id);
    onclose?.();
    return;
  }
  askConfirm({
    title: `Delete “${project.name}”?`,
    message: 'A command is still running in this project. Deleting it will stop the command and remove the layout.',
    confirmLabel: 'Delete project',
    danger: true,
    onconfirm: () => deleteProject(project.id),
    onclose,
  });
}

export function openFirstPane(project: Project, shell: ShellKind): void {
  const pane: Pane = { id: newId(), shell: $state.snapshot(shell) as ShellKind, cwd: '' };
  project.root = leafOf(pane);
  project.activePaneId = pane.id;
}

/** Restarts the pane's shell. `focus: false` for requests from the CLI (don't take the keyboard). */
export function restartPane(paneId: string, focus = true): void {
  delete store.exited[paneId];
  terminals.restart(paneId, focus);
}

/** Looks up the live Pane object (shell + current cwd) for spawning. */
export function paneById(paneId: string): Pane | undefined {
  for (const p of store.ui?.projects ?? []) {
    const f = findPane(p.root, paneId);
    if (f) return f.node.pane;
  }
  return undefined;
}
