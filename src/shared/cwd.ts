import type { ShellKind } from './types';

/**
 * Translate a pane's cwd when a split switches between Windows and WSL shells.
 * Returns '' (= home directory) when there is no sensible equivalent.
 */
export function translateCwd(cwd: string, from: ShellKind, to: ShellKind): string {
  if (!cwd) return '';
  const fromWsl = from.type === 'wsl';
  const toWsl = to.type === 'wsl';
  if (!fromWsl && !toWsl) return cwd;
  if (fromWsl && toWsl) {
    // Paths under /mnt are shared between distros; a distro's own home dir is not.
    return from.distro === to.distro || cwd.startsWith('/mnt/') ? cwd : '';
  }
  if (toWsl) {
    const m = /^([A-Za-z]):\\?(.*)$/.exec(cwd);
    if (!m) return '';
    const rest = m[2]!.replace(/\\/g, '/').replace(/\/$/, '');
    return `/mnt/${m[1]!.toLowerCase()}${rest ? '/' + rest : ''}`;
  }
  const m = /^\/mnt\/([a-z])(?:\/(.*))?$/.exec(cwd);
  if (!m) return '';
  return `${m[1]!.toUpperCase()}:\\${(m[2] ?? '').replace(/\//g, '\\')}`;
}

/** Short display form of a cwd for pane headers. */
export function displayCwd(cwd: string): string {
  return cwd || '~';
}
