import * as pty from 'node-pty';
import type { ShellKind, SpawnOptions } from '@shared/types';
import { buildSpawn, parseOsc7 } from './shellIntegration';
import { WinJob } from './winJob';

/** Flush pending output after this many ms, or sooner when the buffer grows large. */
const BATCH_MS = 5;
const BATCH_MAX_BYTES = 64 * 1024;
const OSC_TAIL_MAX = 4096;
const OSC_RE = /\x1b\](7|133|1337);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
/** Start a replacement spare this long after one is used (don't compete with the pane). */
const SPARE_REFILL_MS = 1500;
const SPARE_PREBUFFER_MAX = 64 * 1024;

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
  /** Pane id, or null while the session is an unassigned spare. */
  paneId: string | null;
  proc: pty.IPty;
  job: WinJob | null;
  buffer: string;
  timer: NodeJS.Timeout | null;
  oscTail: string;
  /** Spare only: true once the spare script is waiting for its folder. */
  spareReady: boolean;
  /** PowerShell bound Lanterm's private paste chord (PSReadLine native multi-line paste). */
  psReadLinePaste: boolean;
}

export interface PtyEvents {
  data(paneId: string, chunk: string): void;
  exit(paneId: string, code: number): void;
  cwd(paneId: string, cwd: string): void;
}

type PsExe = 'pwsh' | 'powershell';

/** OSC 1337 payload our shell integration uses to report the background job count. */
const JOBS_PREFIX = 'lanterm-jobs=';
const debug = process.env['LANTERM_DEBUG'] ? (...a: unknown[]) => console.log('[pty]', ...a) : () => {};

export class PtyManager {
  private sessions = new Map<string, Session>();
  /**
   * Pre-warmed PowerShell processes (profile, PSReadLine and prompt already loaded), one per
   * PowerShell flavour that has been used. A new PowerShell pane adopts one and shows its prompt
   * almost instantly instead of paying PowerShell's ~0.5 s+ startup.
   */
  private spares = new Map<PsExe, Session>();
  private refillTimers = new Map<PsExe, NodeJS.Timeout>();
  private disposed = false;

  constructor(private events: PtyEvents) {}

  spawn(paneId: string, opts: SpawnOptions): void {
    this.kill(paneId);
    if (opts.shell.type === 'powershell' && this.adoptSpare(paneId, opts.shell.exe, opts)) return;
    const session = this.start(paneId, opts.shell, opts.cwd, opts.cols, opts.rows, false);
    if (!session) {
      // Typically a cwd that no longer exists: retry in the home directory.
      if (!opts.cwd) throw new Error('could not start shell');
      this.start(paneId, opts.shell, '', opts.cols, opts.rows, false);
    }
    if (opts.shell.type === 'powershell') this.scheduleSpare(opts.shell.exe);
  }

  /** Keep a spare of this PowerShell flavour ready (e.g. the default shell, at startup). */
  prewarm(shell: ShellKind, delayMs = SPARE_REFILL_MS): void {
    if (shell.type === 'powershell') this.scheduleSpare(shell.exe, delayMs);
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
    this.destroy(s);
  }

  killAll(): void {
    this.disposed = true;
    for (const t of this.refillTimers.values()) clearTimeout(t);
    this.refillTimers.clear();
    for (const s of this.spares.values()) this.destroy(s);
    this.spares.clear();
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }

  isRunning(paneId: string): boolean {
    return this.sessions.has(paneId);
  }

  runtime(paneId: string): PaneRuntime | null {
    return this.sessions.get(paneId) ?? null;
  }

  /**
   * PowerShell at its prompt pastes natively (PSReadLine keeps multi-line text as one editable
   * command). Anywhere else — other shells, or a program running in PowerShell — send text.
   */
  pasteMode(paneId: string): 'native' | 'text' {
    const s = this.sessions.get(paneId);
    return s && s.psReadLinePaste && (s.mark === 'A' || s.mark === 'B') ? 'native' : 'text';
  }

  pasteNative(paneId: string): void {
    // Ctrl+Shift+F12 in VT form; ConPTY turns it into the key event bound to PSReadLine Paste.
    this.sessions.get(paneId)?.proc.write('\x1b[24;6~');
  }

  /**
   * True when closing the pane would interrupt work: a command is running (OSC 133 C),
   * background jobs exist, or the shell has child processes. Unknown counts as not busy.
   */
  busy(paneId: string): boolean {
    const s = this.sessions.get(paneId);
    if (!s) return false;
    if (s.mark === 'C' || s.jobs > 0) return true;
    return s.shell.type !== 'wsl' && this.processCount(paneId) > 1;
  }

  /** Live processes in the pane's job (shell = 1). -1 when unknown. */
  processCount(paneId: string): number {
    const job = this.sessions.get(paneId)?.job;
    return job ? job.activeProcesses() : -1;
  }

  // ---- internals ----

  private start(paneId: string | null, shell: ShellKind, cwd: string, cols: number, rows: number, spare: boolean): Session | null {
    const cmd = buildSpawn(shell, cwd, spare);
    let proc: pty.IPty;
    try {
      proc = pty.spawn(cmd.file, cmd.args, {
        name: 'xterm-256color',
        cols: Math.max(1, cols),
        rows: Math.max(1, rows),
        cwd: cmd.cwd,
        env: cmd.env,
        useConptyDll: true,
      });
    } catch {
      return null;
    }
    const s: Session = {
      paneId,
      proc,
      job: WinJob.forProcess(proc.pid),
      buffer: '',
      timer: null,
      oscTail: '',
      spareReady: false,
      psReadLinePaste: false,
      shell,
      mark: null,
      jobs: 0,
      lastOutput: Date.now(),
    };
    if (paneId) this.sessions.set(paneId, s);

    proc.onData((data) => {
      s.lastOutput = Date.now();
      this.scanOsc(s, data);
      if (s.paneId === null) {
        // Spare: no terminal is attached yet, so answer ConPTY's startup queries the way xterm.js
        // would (otherwise ConPTY waits ~3 s for a reply before the shell runs), and drop them
        // from the held-back output so the pane's terminal doesn't answer them again on adoption.
        if (/\x1b\[0?c/.test(data)) proc.write('\x1b[?1;2c');
        if (data.includes('\x1b[6n')) proc.write('\x1b[1;1R');
        s.buffer += data.replace(/\x1b\[0?c|\x1b\[6n/g, '');
        if (s.buffer.length > SPARE_PREBUFFER_MAX) s.buffer = s.buffer.slice(-SPARE_PREBUFFER_MAX);
        return;
      }
      s.buffer += data;
      if (s.buffer.length >= BATCH_MAX_BYTES) this.flush(s);
      else if (!s.timer) s.timer = setTimeout(() => this.flush(s), BATCH_MS);
    });
    proc.onExit(({ exitCode }) => {
      if (s.paneId === null) {
        // A spare died before being used: forget it; a later spawn will schedule another.
        debug('spare exited', exitCode, JSON.stringify(s.buffer.slice(-300)));
        for (const [exe, sp] of this.spares) if (sp === s) this.spares.delete(exe);
        s.job?.close();
        return;
      }
      this.flush(s);
      if (this.sessions.get(s.paneId) !== s) return; // killed on purpose
      this.sessions.delete(s.paneId);
      s.job?.close();
      this.events.exit(s.paneId, exitCode);
    });
    return s;
  }

  private adoptSpare(paneId: string, exe: PsExe, opts: SpawnOptions): boolean {
    const s = this.spares.get(exe);
    debug('adopt?', exe, s ? (s.spareReady ? 'ready' : 'not ready') : 'none');
    if (!s || !s.spareReady) return false;
    this.spares.delete(exe);
    s.paneId = paneId;
    this.sessions.set(paneId, s);
    try {
      s.proc.resize(Math.max(1, opts.cols), Math.max(1, opts.rows));
    } catch {
      // ignore
    }
    // The spare is waiting (no echo) for "<folder>\r"; the prompt follows immediately.
    s.proc.write(opts.cwd.replace(/[\r\n]/g, '') + '\r');
    if (s.buffer) this.flush(s);
    this.scheduleSpare(exe);
    return true;
  }

  private scheduleSpare(exe: PsExe, delayMs = SPARE_REFILL_MS): void {
    if (this.disposed || this.spares.has(exe) || this.refillTimers.has(exe)) return;
    this.refillTimers.set(
      exe,
      setTimeout(() => {
        this.refillTimers.delete(exe);
        if (this.disposed || this.spares.has(exe)) return;
        const s = this.start(null, { type: 'powershell', exe }, '', 120, 30, true);
        debug('spare started', exe, !!s);
        if (s) this.spares.set(exe, s);
      }, delayMs),
    );
  }

  private destroy(s: Session): void {
    if (s.timer) clearTimeout(s.timer);
    try {
      s.proc.kill();
    } catch {
      // Already gone.
    }
    s.job?.close();
  }

  private scanOsc(s: Session, data: string): void {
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
        if (cwd && s.paneId) this.events.cwd(s.paneId, cwd);
      } else if (code === '133') {
        const mark = payload[0];
        if (mark === 'A' || mark === 'B' || mark === 'C' || mark === 'D') s.mark = mark;
      } else if (code === '1337') {
        if (payload.startsWith(JOBS_PREFIX)) s.jobs = parseInt(payload.slice(JOBS_PREFIX.length), 10) || 0;
        else if (payload === 'lanterm-paste=psreadline') s.psReadLinePaste = true;
        else if (payload === 'lanterm-spare-ready') {
          s.spareReady = true;
          debug('spare ready');
        }
      }
    }
    // Keep an unterminated OSC for the next chunk.
    const open = text.lastIndexOf('\x1b]');
    if (open >= end && text.length - open < OSC_TAIL_MAX) s.oscTail = text.slice(open);
  }

  private flush(s: Session): void {
    if (s.timer) {
      clearTimeout(s.timer);
      s.timer = null;
    }
    if (!s.buffer || !s.paneId) return;
    const chunk = s.buffer;
    s.buffer = '';
    this.events.data(s.paneId, chunk);
  }
}
