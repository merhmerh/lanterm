import { createHash } from 'node:crypto';
import { userInfo } from 'node:os';

/**
 * The named pipe the `latm` CLI talks to: one per Windows user, plus a hash of LANTERM_DATA_DIR for
 * test / second dev copies. cli/pipe.go computes the same name when LANTERM_PIPE isn't set (calls
 * from outside a Lanterm pane) — keep the two in sync.
 */
export function pipeName(): string {
  const user = userInfo().username.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  const dataDir = process.env['LANTERM_DATA_DIR'];
  const suffix = dataDir ? '-' + createHash('sha256').update(dataDir).digest('hex').slice(0, 8) : '';
  return `\\\\.\\pipe\\lanterm-${user}${suffix}`;
}
