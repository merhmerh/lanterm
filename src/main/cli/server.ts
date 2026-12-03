// The `latm` CLI's side of Lanterm: a named pipe (\\.\pipe\lanterm-<user>) served by main. One JSON
// line in, one JSON line out, then the connection closes:
//   → {"v":1,"op":"restart","args":{...},"token":"<LANTERM_TOKEN>","cwd":"...","distro":"Ubuntu"}
//   ← {"ok":true,"data":...} | {"ok":false,"error":"...","code":2}
// The token says which pane is calling; without one (outside Lanterm) only read-only commands and
// `new` / `show` are allowed, unless the user turned on Settings → "Let apps outside Lanterm control
// panes" (see ops.ts). The client is cli/ (Go). See docs/decisions.md D17.
import { createServer, type Server, type Socket } from 'node:net';
import type { AppState } from '@shared/types';
import type { PtyManager } from '../ptyManager';
import { callerFor, type CliOps } from './ops';
import { pipeName } from './pipeName';
import { CliError } from './targets';

const MAX_REQUEST = 1024 * 1024;

interface Request {
  v?: number;
  op?: unknown;
  args?: unknown;
  token?: unknown;
  cwd?: unknown;
  distro?: unknown;
}

export function startCliServer(ops: CliOps, ptys: PtyManager, state: () => AppState): Server {
  const server = createServer((sock) => handle(sock, ops, ptys, state));
  server.on('error', (err) => console.error('[cli] pipe server error', err));
  server.listen(pipeName());
  return server;
}

function handle(sock: Socket, ops: CliOps, ptys: PtyManager, state: () => AppState): void {
  let buf = '';
  let done = false;
  sock.setEncoding('utf8');
  sock.on('error', () => {});
  const reply = (body: object) => {
    if (done) return;
    done = true;
    sock.end(JSON.stringify(body) + '\n');
  };
  sock.on('data', (chunk: string) => {
    if (done) return;
    buf += chunk;
    if (buf.length > MAX_REQUEST) return reply({ ok: false, error: 'Request too large.', code: 1 });
    const nl = buf.indexOf('\n');
    if (nl < 0) return;
    let req: Request;
    try {
      req = JSON.parse(buf.slice(0, nl)) as Request;
    } catch {
      return reply({ ok: false, error: 'Malformed request.', code: 1 });
    }
    void answer(req, ops, ptys, state).then(reply);
  });
}

async function answer(req: Request, ops: CliOps, ptys: PtyManager, state: () => AppState): Promise<object> {
  try {
    if (typeof req.op !== 'string') throw new CliError('Malformed request.');
    const args = typeof req.args === 'object' && req.args !== null ? (req.args as Record<string, unknown>) : {};
    const token = typeof req.token === 'string' ? req.token : '';
    const paneId = ptys.paneForToken(token);
    // A stale token (shell restarted, project slept) is treated like a call from outside.
    const caller = callerFor(
      state(),
      paneId,
      typeof req.cwd === 'string' ? req.cwd : '',
      typeof req.distro === 'string' && req.distro ? req.distro : null,
    );
    return { ok: true, data: (await ops.run(req.op, args, caller)) ?? null };
  } catch (err) {
    if (err instanceof CliError) return { ok: false, error: err.message, code: err.code };
    console.error('[cli]', err);
    return { ok: false, error: `Lanterm error: ${String((err as Error)?.message ?? err)}`, code: 1 };
  }
}
