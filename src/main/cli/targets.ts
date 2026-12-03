// Resolves `latm` targets: "project:pane", "project", or "pane" (inside a pane: in its own project).
// Each part is a short id (a unique prefix of the UUID, 4+ characters), a name (case-insensitive),
// or — for panes — the command the pane is running or ran last. Pane order: id, name, running
// command, last command, then a unique partial match of a command or name.
import type { AppState, Pane, PaneNode, Project } from '@shared/types';
import type { PaneInfo } from '../ptyManager';

export const CODE = { error: 1, notFound: 2, refused: 4 } as const;

export class CliError extends Error {
  constructor(
    message: string,
    public code: number = CODE.error,
  ) {
    super(message);
  }
}

/** Who is calling: the pane whose LANTERM_TOKEN came with the request (null = outside Lanterm). */
export interface Caller {
  paneId: string | null;
  /** The pane's project; outside Lanterm, the project with a pane in the caller's folder (or null). */
  projectId: string | null;
  /** The caller's folder: a Windows path, or a Linux path when `distro` is set. */
  cwd: string;
  distro: string | null;
}

const SHORT_MIN = 6;

/** Shortest prefix (at least 6 characters) that tells each id apart from the others. */
export function shortIds(ids: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of ids) {
    let n = SHORT_MIN;
    while (n < id.length && ids.some((o) => o !== id && o.startsWith(id.slice(0, n)))) n++;
    out.set(id, id.slice(0, n));
  }
  return out;
}

export function panesOf(node: PaneNode | null, out: Pane[] = []): Pane[] {
  if (!node) return out;
  if (node.kind === 'leaf') out.push(node.pane);
  else for (const c of node.children) panesOf(c, out);
  return out;
}

export function projectOfPane(state: AppState, paneId: string): Project | undefined {
  return state.projects.find((p) => panesOf(p.root).some((x) => x.id === paneId));
}

export function projectLabel(p: Project): string {
  return p.scratch ? 'Quick shell' : p.name;
}

const isIdPrefix = (q: string) => /^[0-9a-f-]{4,}$/i.test(q);

function pick<T>(matches: T[], what: string, query: string, describe: (t: T) => string): T | null {
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new CliError(`"${query}" matches ${matches.length} ${what}s: ${matches.map(describe).join(', ')}. Use an id.`, CODE.notFound);
  }
  return null;
}

/** Finds a project by id, id prefix or name; null when nothing matches. */
export function findProject(state: AppState, query: string): Project | null {
  const q = query.trim();
  const lower = q.toLowerCase();
  const describe = (p: Project) => `${projectLabel(p)} (${p.id.slice(0, SHORT_MIN)})`;
  const exactId = state.projects.find((p) => p.id.toLowerCase() === lower);
  if (exactId) return exactId;
  if (isIdPrefix(q)) {
    const byId = pick(state.projects.filter((p) => p.id.toLowerCase().startsWith(lower)), 'project', q, describe);
    if (byId) return byId;
  }
  const byName = state.projects.filter((p) => projectLabel(p).toLowerCase() === lower || (p.scratch && lower === 'quick'));
  return pick(byName, 'project', q, describe);
}

export function requireProject(state: AppState, query: string): Project {
  const p = findProject(state, query);
  if (!p) throw new CliError(`No project "${query}". Run \`latm list\` to see them.`, CODE.notFound);
  return p;
}

/** Command lines compare loosely: case and runs of spaces don't matter. */
export const normCommand = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Finds a pane in `project` by id, id prefix, name or command; null when nothing matches. */
export function findPane(project: Project, query: string, info: (paneId: string) => PaneInfo): Pane | null {
  const q = query.trim();
  const lower = q.toLowerCase();
  const panes = panesOf(project.root);
  const describe = (p: Pane) => {
    const i = info(p.id);
    const cmd = i.command ?? i.lastCommand;
    return `${p.id.slice(0, SHORT_MIN)}${p.name ? ` "${p.name}"` : ''}${cmd ? ` (${cmd})` : ''}`;
  };
  const exactId = panes.find((p) => p.id.toLowerCase() === lower);
  if (exactId) return exactId;
  if (isIdPrefix(q)) {
    const byId = pick(panes.filter((p) => p.id.toLowerCase().startsWith(lower)), 'pane', q, describe);
    if (byId) return byId;
  }
  const byName = pick(
    panes.filter((p) => p.name?.toLowerCase() === lower),
    'pane',
    q,
    describe,
  );
  if (byName) return byName;
  const norm = normCommand;
  const wanted = norm(q);
  const running = panes.filter((p) => norm(info(p.id).command) === wanted);
  const r = pick(running, 'pane', q, describe);
  if (r) return r;
  const last = panes.filter((p) => norm(info(p.id).command ?? info(p.id).lastCommand) === wanted);
  const l = pick(last, 'pane', q, describe);
  if (l) return l;
  const partial = panes.filter((p) => {
    const i = info(p.id);
    return norm(i.command).includes(wanted) || norm(i.lastCommand).includes(wanted) || norm(p.name).includes(wanted);
  });
  return pick(partial, 'pane', q, describe);
}

export interface Target {
  project: Project;
  pane: Pane;
}

/**
 * "project:pane", "project", "pane" or nothing. Without a project part, a pane is looked up in the
 * caller's project. Without a pane part: the caller's own pane if it is in that project, else the
 * project's active pane. A colon also appears in commands ("pnpm dev:web"), so when the part before
 * the first colon isn't a project, the whole text is tried as a pane.
 */
export function resolveTarget(state: AppState, target: string | undefined, caller: Caller, info: (paneId: string) => PaneInfo): Target {
  const t = (target ?? '').trim();
  const callerProject = caller.projectId ? state.projects.find((p) => p.id === caller.projectId) : undefined;
  const defaultPane = (project: Project): Target => {
    const panes = panesOf(project.root);
    const pane =
      panes.find((p) => p.id === caller.paneId) ?? panes.find((p) => p.id === project.activePaneId) ?? panes[0];
    if (!pane) throw new CliError(`Project "${projectLabel(project)}" has no panes.`, CODE.notFound);
    return { project, pane };
  };
  const inProject = (project: Project, paneQuery: string): Target => {
    if (!paneQuery) return defaultPane(project);
    const pane = findPane(project, paneQuery, info);
    if (!pane) throw new CliError(`No pane "${paneQuery}" in ${projectLabel(project)}. Run \`latm panes\` to see them.`, CODE.notFound);
    return { project, pane };
  };

  if (!t) {
    if (!callerProject) throw new CliError('Name a project (`project` or `project:pane`); this terminal is not a Lanterm pane.', CODE.notFound);
    return defaultPane(callerProject);
  }
  const colon = t.indexOf(':');
  if (colon >= 0) {
    const project = colon === 0 ? callerProject : findProject(state, t.slice(0, colon));
    if (project) return inProject(project, t.slice(colon + 1));
    if (colon === 0) throw new CliError('This terminal is not a Lanterm pane; name the project before the colon.', CODE.notFound);
  }
  // A pane of the caller's project, else a project.
  if (callerProject) {
    const pane = findPane(callerProject, t, info);
    if (pane) return { project: callerProject, pane };
  }
  const project = findProject(state, t);
  if (project) return defaultPane(project);
  throw new CliError(
    callerProject
      ? `No pane "${t}" in ${projectLabel(callerProject)} and no project "${t}". Run \`latm panes\` or \`latm list\`.`
      : `No project "${t}". Run \`latm list\` to see them.`,
    CODE.notFound,
  );
}
