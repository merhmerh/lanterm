// Domain + IPC types shared by main, preload and renderer.

export type ShellKind =
  | { type: 'powershell'; exe: 'pwsh' | 'powershell' }
  | { type: 'cmd' }
  | { type: 'wsl'; distro: string };

export interface SpawnOptions {
  shell: ShellKind;
  cwd: string;
  cols: number;
  rows: number;
}

/** API exposed on `window.myterm` by the preload script. */
export interface MytermApi {
  pty: {
    spawn(paneId: string, opts: SpawnOptions): Promise<void>;
    write(paneId: string, data: string): void;
    resize(paneId: string, cols: number, rows: number): void;
    kill(paneId: string): void;
    onData(cb: (paneId: string, chunk: string) => void): () => void;
    onExit(cb: (paneId: string, code: number) => void): () => void;
  };
}

export const IPC = {
  ptySpawn: 'pty:spawn',
  ptyWrite: 'pty:write',
  ptyResize: 'pty:resize',
  ptyKill: 'pty:kill',
  ptyData: 'pty:data',
  ptyExit: 'pty:exit',
} as const;
