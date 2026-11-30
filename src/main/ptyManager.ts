import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as pty from 'node-pty';
import type { ShellKind, SpawnOptions } from '@shared/types';

/** Flush pending output after this many ms, or sooner when the buffer grows large. */
const BATCH_MS = 5;
const BATCH_MAX_BYTES = 64 * 1024;

interface Session {
  proc: pty.IPty;
  buffer: string;
  timer: NodeJS.Timeout | null;
}

export interface PtyEvents {
  data(paneId: string, chunk: string): void;
  exit(paneId: string, code: number): void;
}

function resolvePowerShell(exe: 'pwsh' | 'powershell'): string {
  if (exe === 'pwsh') {
    const pf = process.env['ProgramFiles'] ?? 'C:\\Program Files';
    const pwsh = join(pf, 'PowerShell', '7', 'pwsh.exe');
    if (existsSync(pwsh)) return pwsh;
  }
  return 'powershell.exe';
}

function commandFor(shell: ShellKind): { file: string; args: string[] } {
  switch (shell.type) {
    case 'powershell':
      return { file: resolvePowerShell(shell.exe), args: ['-NoLogo'] };
    case 'cmd':
      return { file: 'cmd.exe', args: [] };
    case 'wsl':
      return { file: 'wsl.exe', args: ['-d', shell.distro] };
  }
}

export class PtyManager {
  private sessions = new Map<string, Session>();

  constructor(private events: PtyEvents) {}

  spawn(paneId: string, opts: SpawnOptions): void {
    this.kill(paneId);
    const { file, args } = commandFor(opts.shell);
    const proc = pty.spawn(file, args, {
      name: 'xterm-256color',
      cols: Math.max(1, opts.cols),
      rows: Math.max(1, opts.rows),
      cwd: opts.cwd || homedir(),
      env: { ...process.env, TERM_PROGRAM: 'myterm', COLORTERM: 'truecolor' } as Record<string, string>,
      useConptyDll: true,
    });
    const session: Session = { proc, buffer: '', timer: null };
    this.sessions.set(paneId, session);

    proc.onData((data) => {
      session.buffer += data;
      if (session.buffer.length >= BATCH_MAX_BYTES) this.flush(paneId, session);
      else if (!session.timer) session.timer = setTimeout(() => this.flush(paneId, session), BATCH_MS);
    });
    proc.onExit(({ exitCode }) => {
      this.flush(paneId, session);
      if (this.sessions.get(paneId) === session) this.sessions.delete(paneId);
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
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id);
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
