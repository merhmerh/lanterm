import type { AppState, PaneNode } from '@shared/types';
import type { PtyManager } from './ptyManager';

// Overridable for automated tests only.
const CHECK_INTERVAL_MS = Number(process.env['LANTERM_IDLE_CHECK_MS']) || 60_000;
const IDLE_MS = Number(process.env['LANTERM_IDLE_MS']) || 10 * 60_000;

function paneIds(node: PaneNode | null, out: string[] = []): string[] {
  if (!node) return out;
  if (node.kind === 'leaf') out.push(node.pane.id);
  else for (const c of node.children) paneIds(c, out);
  return out;
}

/**
 * Puts non-visible projects to sleep only when every pane is provably idle (docs/spec.md):
 * at a prompt, no background jobs, no Windows child processes, no output for 10 minutes.
 * Anything unknown (e.g. no shell integration signal yet) counts as busy.
 */
export class IdleMonitor {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private ptys: PtyManager,
    private getState: () => AppState,
    private onSlept: (projectId: string) => void,
  ) {}

  start(): void {
    this.timer ??= setInterval(() => this.check(), CHECK_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  check(now = Date.now()): void {
    const state = this.getState();
    for (const project of state.projects) {
      if (project.id === state.visibleProjectId) continue;
      const ids = paneIds(project.root).filter((id) => this.ptys.isRunning(id));
      if (ids.length === 0) continue;
      if (!ids.every((id) => this.paneIdle(id, now))) continue;
      for (const id of ids) this.ptys.kill(id);
      this.onSlept(project.id);
    }
  }

  private paneIdle(paneId: string, now: number): boolean {
    const rt = this.ptys.runtime(paneId);
    if (!rt) return true;
    if (now - rt.lastOutput < IDLE_MS) return false;
    if (rt.jobs > 0) return false;
    if (rt.shell.type === 'cmd') {
      // cmd has no "command started" hook: require a prompt seen and no child processes.
      if (rt.mark === null) return false;
    } else if (rt.mark !== 'A' && rt.mark !== 'B' && rt.mark !== 'D') {
      return false;
    }
    if (rt.shell.type !== 'wsl') {
      const n = this.ptys.processCount(paneId);
      if (n !== 1) return false; // child processes running (or unknown)
    }
    return true;
  }
}
