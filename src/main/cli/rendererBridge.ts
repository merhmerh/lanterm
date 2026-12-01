// Asks the renderer to do UI-owned work for the CLI (create/show/wake projects, notices, restart a
// shell): `cli:request(id, op, args)` → `cli:reply(id, ok, data)`. Requests wait until the renderer
// has loaded its state (`cli:ready`).
import { ipcMain } from 'electron';
import { IPC } from '@shared/types';
import { CliError } from './targets';

const TIMEOUT_MS = 15_000;

interface Pending {
  resolve(data: unknown): void;
  reject(err: Error): void;
  timer: NodeJS.Timeout;
}

export class RendererBridge {
  private ready = false;
  private queue: (() => void)[] = [];
  private pending = new Map<number, Pending>();
  private nextId = 1;

  constructor(private send: (channel: string, ...args: unknown[]) => boolean) {
    ipcMain.on(IPC.cliReady, () => {
      this.ready = true;
      for (const f of this.queue.splice(0)) f();
    });
    ipcMain.on(IPC.cliReply, (_e, id: number, ok: boolean, data: unknown) => {
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      clearTimeout(p.timer);
      if (ok) p.resolve(data);
      else p.reject(new CliError(String(data)));
    });
  }

  call<T = unknown>(op: string, args: Record<string, unknown> = {}): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new CliError('Lanterm did not answer in time (is the window still loading?).'));
      }, TIMEOUT_MS);
      this.pending.set(id, { resolve: resolve as (d: unknown) => void, reject, timer });
      const go = () => {
        if (!this.send(IPC.cliRequest, id, op, args)) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(new CliError('Lanterm has no window right now.'));
        }
      };
      if (this.ready) go();
      else this.queue.push(go);
    });
  }
}
