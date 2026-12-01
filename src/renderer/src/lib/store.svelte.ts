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
  /** Exit code of panes whose shell has exited. */
  exited: Record<string, number>;
  searchPaneId: string | null;
  settingsOpen: boolean;
  renamingProjectId: string | null;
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
  searchPaneId: null,
  settingsOpen: false,
  renamingProjectId: null,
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
  const state = await window.myterm.state.get();
  const { window: _w, ...rest } = state;
  store.ui = rest;
  if (rest.visibleProjectId) store.awake[rest.visibleProjectId] = true;

  window.myterm.pane.onCwd((paneId, cwd) => {
    for (const p of store.ui?.projects ?? []) {
      const f = findPane(p.root, paneId);
      if (f) {
        if (f.node.pane.cwd !== cwd) f.node.pane.cwd = cwd;
        return;
      }
    }
  });
  window.myterm.project.onSlept((projectId) => sleepProject(projectId, false));
  void window.myterm.shells.list().then((s) => (store.shells = s));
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

export function split(project: Project, source: Pane, dir: SplitDir, shell?: ShellKind): void {
  const target = shell ?? source.shell;
  const pane: Pane = { id: newId(), shell: $state.snapshot(target) as ShellKind, cwd: translateCwd(source.cwd, source.shell, target) };
  splitPane(project, source.id, dir, pane);
}

export function closePane(project: Project, paneId: string): void {
  terminals.dispose(paneId, { kill: true });
  delete store.exited[paneId];
  if (store.searchPaneId === paneId) store.searchPaneId = null;
  removePane(project, paneId);
}

/** Closes a pane, asking first if a command is still running in it. */
export async function requestClosePane(project: Project, paneId: string): Promise<void> {
  if (!store.exited[paneId] && (await window.myterm.pty.busy([paneId]))) {
    askConfirm({
      title: 'Close this terminal?',
      message: 'A command is still running in this pane. Closing it will stop the command.',
      confirmLabel: 'Close terminal',
      danger: true,
      onconfirm: () => closePane(project, paneId),
    });
  } else closePane(project, paneId);
}

/** Deletes a project after confirmation (always asked: it removes a saved layout). */
export async function requestDeleteProject(project: Project, onclose?: () => void): Promise<void> {
  const panes = allPanes(project.root);
  const running = store.awake[project.id] ? panes.length : 0;
  const busy = running > 0 && (await window.myterm.pty.busy(panes.map((p) => p.id)));
  askConfirm({
    title: `Delete “${project.name}”?`,
    message: busy
      ? 'A command is still running in this project. Its terminals will be closed and the layout removed. This can’t be undone.'
      : running
        ? `Its ${running} terminal${running === 1 ? '' : 's'} will be closed and the layout removed. This can’t be undone.`
        : 'Its saved layout will be removed. This can’t be undone.',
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

export function restartPane(paneId: string): void {
  delete store.exited[paneId];
  terminals.restart(paneId);
}

/** Looks up the live Pane object (shell + current cwd) for spawning. */
export function paneById(paneId: string): Pane | undefined {
  for (const p of store.ui?.projects ?? []) {
    const f = findPane(p.root, paneId);
    if (f) return f.node.pane;
  }
  return undefined;
}
