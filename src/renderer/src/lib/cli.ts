// UI-owned work requested by the `latm` CLI through main (src/main/cli/rendererBridge.ts).
// Nothing here steals focus or switches the visible project unless the command asks for it
// (show, focus, new without --no-show).
import type { Project, ShellKind, SplitDir } from '@shared/types';
import * as terminals from './terminals';
import { findPane } from './tree';
import {
  addProjectAt,
  notify,
  paneById,
  projectById,
  renameProject,
  restartPane,
  setActivePane,
  setPaneName,
  setProjectIcon,
  showProject,
  sleepProject,
  split,
  store,
} from './store.svelte';

type Args = Record<string, unknown>;

function project(args: Args): Project {
  const p = projectById(String(args['projectId']));
  if (!p) throw new Error('That project no longer exists.');
  return p;
}

function projectOfPane(paneId: string): Project {
  const p = store.ui?.projects.find((x) => findPane(x.root, paneId));
  if (!p) throw new Error('That pane no longer exists.');
  return p;
}

const ops: Record<string, (args: Args) => unknown> = {
  newProject(args) {
    const { project: p, pane } = addProjectAt(String(args['name']), args['shell'] as ShellKind, String(args['cwd'] ?? ''), {
      show: !!args['show'],
      wake: !!args['wake'],
    });
    return { projectId: p.id, paneId: pane.id };
  },
  show(args) {
    showProject(project(args).id);
  },
  wake(args) {
    store.awake[project(args).id] = true;
  },
  rename(args) {
    renameProject(project(args).id, String(args['name']));
  },
  sleep(args) {
    sleepProject(project(args).id);
  },
  setIcon(args) {
    setProjectIcon(project(args).id, String(args['icon']));
  },
  notice(args) {
    notify(String(args['paneId']), String(args['text']));
  },
  restartShell(args) {
    const paneId = String(args['paneId']);
    if (terminals.get(paneId)) return restartPane(paneId, false);
    // Asleep: waking starts a fresh shell anyway.
    store.awake[projectOfPane(paneId).id] = true;
  },
  setPaneName(args) {
    const paneId = String(args['paneId']);
    if (!paneById(paneId)) throw new Error('That pane no longer exists.');
    setPaneName(paneId, String(args['name'] ?? ''));
  },
  /** Splits a pane without taking the keyboard; wakes its project so the new shell starts. */
  split(args) {
    const sourceId = String(args['paneId']);
    const p = projectOfPane(sourceId);
    const source = paneById(sourceId)!;
    const name = typeof args['name'] === 'string' ? args['name'] : undefined;
    const pane = split(p, source, args['dir'] === 'column' ? 'column' : ('row' as SplitDir), (args['shell'] as ShellKind | undefined) ?? undefined, {
      ...(name ? { name } : {}),
      focus: false,
    });
    store.awake[p.id] = true;
    return { paneId: pane.id };
  },
  /** Shows the pane's project and puts the keyboard in the pane. */
  focus(args) {
    const paneId = String(args['paneId']);
    const p = projectOfPane(paneId);
    showProject(p.id);
    setActivePane(p, paneId);
    requestAnimationFrame(() => terminals.focus(paneId));
  },
  read(args) {
    const paneId = String(args['paneId']);
    const text = terminals.readText(paneId, { lines: Number(args['lines']) || 50, lastCommand: !!args['lastCommand'] });
    if (text === null) throw new Error("That pane's project is asleep; nothing is on screen. Wake it first (e.g. `latm show`).");
    return { text };
  },
};

export function initCli(): void {
  window.lanterm.cli.onRequest((id, op, args) => {
    try {
      const fn = ops[op];
      if (!fn) throw new Error(`Unknown request "${op}".`);
      window.lanterm.cli.reply(id, true, fn(args) ?? null);
    } catch (err) {
      window.lanterm.cli.reply(id, false, err instanceof Error ? err.message : String(err));
    }
  });
  window.lanterm.cli.ready();
}
