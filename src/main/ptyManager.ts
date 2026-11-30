import * as pty from 'node-pty';
import type { ShellKind, SpawnOptions } from '@shared/types';
import { buildSpawn, parseOsc7 } from './shellIntegration';
import { WinJob } from './winJob';

/** Flush pending output after this many ms, or sooner when the buffer grows large. */
const BATCH_MS = 5;
const BATCH_MAX_BYTES = 64 * 1024;
const OSC_TAIL_MAX = 4096;
const OSC_RE = /\x1b\](7|133|1337);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;

/** Shell-integration-derived runtime info for one pane (used by the idle monitor). */
export interface PaneRuntime {
  shell: ShellKind;
  /** Last OSC 133 mark: A/B = at prompt, C = command running, D = finished. null = no integration seen. */
  mark: 'A' | 'B' | 'C' | 'D' | null;
  /** Background jobs reported by bash/zsh/fish. */
  jobs: number;
  lastOutput: number;
}

interface Session extends PaneRuntime {
  proc: pty.IPty;
  job: WinJob | null;
  buffer: string;
  timer: NodeJS.Timeout | null;
  oscTail: string;
}

export interface PtyEvents {
  data(paneId: string, chunk: string): void;
  exit(paneId: string, code: number): void;
  cwd(paneId: string, cwd: string): void;
}

export class PtyManager {
  private sessions = new Map<string, Session>();

  constructor(private events: PtyEvents) {}

  spawn(paneId: string, opts: SpawnOptions): void {
    this.kill(paneId);
    const cmd = buildSpawn(opts.shell, opts.cwd);
    let proc: pty.IPty;
    try {
      proc = pty.spawn(cmd.file, cmd.args, {
        name: 'xterm-256color',
        cols: Math.max(1, opts.cols),
        rows: Math.max(1, opts.rows),
        cwd: cmd.cwd,
        env: cmd.env,
        useConptyDll: true,
      });
    } catch (err) {
      // Typically a cwd that no longer exists: retry in the home directory.
      if (!opts.cwd) throw err;
      return this.spawn(paneId, { ...opts, cwd: '' });
    }
    const session: Session = {
      proc,
      job: WinJob.forProcess(proc.pid),
      buffer: '',
      timer: null,
      oscTail: '',
      shell: opts.shell,
      mark: null,
      jobs: 0,
      lastOutput: Date.now(),
    };
    this.sessions.set(paneId, session);

    proc.onData((data) => {
      session.lastOutput = Date.now();
      this.scanOsc(paneId, session, data);
      session.buffer += data;
      if (session.buffer.length >= BATCH_MAX_BYTES) this.flush(paneId, session);
      else if (!session.timer) session.timer = setTimeout(() => this.flush(paneId, session), BATCH_MS);
    });
    proc.onExit(({ exitCode }) => {
      this.flush(paneId, session);
      if (this.sessions.get(paneId) !== session) return; // killed on purpose
      this.sessions.delete(paneId);
      session.job?.close();
      this.events.exit(paneId, exitCode);
    });
  }

  write(paneId: string, data: string): void {
    this.sessions.get(paneId)?.proc.write(data);
  }

  resize(paneId: string, cols: number, rows: number): void {
    const s = this.sessions.get(paneId);
    if (!s || cols < 1 || rows < 1) return;
    try {
      s.proc.resize(cols, rows);
    } catch {
      // The process may have exited between the check and the call.
    }
  }

  /** Kills the pane's shell and its whole process tree. */
  kill(paneId: string): void {
    const s = this.sessions.get(paneId);
    if (!s) return;
    this.sessions.delete(paneId);
    if (s.timer) clearTimeout(s.timer);
    try {
      s.proc.kill();
    } catch {
      // Already gone.
    }
    s.job?.close();
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }

  isRunning(paneId: string): boolean {
    return this.sessions.has(paneId);
  }

  runtime(paneId: string): PaneRuntime | null {
    return this.sessions.get(paneId) ?? null;
  }

  /** Live processes in the pane's job (shell = 1). -1 when unknown. */
  processCount(paneId: string): number {
    const job = this.sessions.get(paneId)?.job;
    return job ? job.activeProcesses() : -1;
  }

  private scanOsc(paneId: string, s: Session, data: string): void {
    if (!s.oscTail && !data.includes('\x1b]')) return;
    const text = s.oscTail + data;
    s.oscTail = '';
    OSC_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let end = 0;
    while ((m = OSC_RE.exec(text))) {
      end = OSC_RE.lastIndex;
      const [, code, payload = ''] = m;
      if (code === '7') {
        const cwd = parseOsc7(payload, s.shell);
        if (cwd) this.events.cwd(paneId, cwd);
      } else if (code === '133') {
        const mark = payload[0];
        if (mark === 'A' || mark === 'B' || mark === 'C' || mark === 'D') s.mark = mark;
      } else if (code === '1337' && payload.startsWith('myterm-jobs=')) {
        s.jobs = parseInt(payload.slice(12), 10) || 0;
      }
    }
    // Keep an unterminated OSC for the next chunk.
    const open = text.lastIndexOf('\x1b]');
    if (open >= end && text.length - open < OSC_TAIL_MAX) s.oscTail = text.slice(open);
  }

  private flush(paneId: string, s: Session): void {
    if (s.timer) {
      clearTimeout(s.timer);
      s.timer = null;
    }
    if (!s.buffer) return;
    const chunk = s.buffer;
    s.buffer = '';
    this.events.data(paneId, chunk);
  }
}
