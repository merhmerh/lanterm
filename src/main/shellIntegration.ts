import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { app } from 'electron';
import type { ShellKind } from '@shared/types';
import { pwshPath } from './shells';

export function integrationDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'shell-integration')
    : join(app.getAppPath(), 'resources', 'shell-integration');
}

const psEncoded = new Map<boolean, string>();
function powershellEncodedCommand(spare: boolean): string {
  let enc = psEncoded.get(spare);
  if (!enc) {
    let script = readFileSync(join(integrationDir(), 'lanterm.ps1'), 'utf8');
    if (spare) script += '\n' + readFileSync(join(integrationDir(), 'lanterm-spare.ps1'), 'utf8');
    enc = Buffer.from(script, 'utf16le').toString('base64');
    psEncoded.set(spare, enc);
  }
  return enc;
}

// cmd has no hooks, so integration lives in PROMPT: $e = ESC, $P = cwd, $G = '>'.
const CMD_PROMPT_PREFIX = '$e]133;D$e\\$e]7;file://localhost/$P$e\\$e]133;A$e\\';
const CMD_PROMPT_SUFFIX = '$e]133;B$e\\';

export interface SpawnCommand {
  file: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

/**
 * `spare: true` builds a pre-warmed PowerShell that waits for its folder on stdin
 * (see lanterm-spare.ps1 and SparePool).
 */
export function buildSpawn(shell: ShellKind, cwd: string, spare = false): SpawnCommand {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  env['TERM_PROGRAM'] = 'lanterm';
  env['COLORTERM'] = 'truecolor';
  const home = homedir();

  switch (shell.type) {
    case 'powershell': {
      const file = (shell.exe === 'pwsh' && pwshPath()) || 'powershell.exe';
      return {
        file,
        args: ['-NoLogo', '-NoExit', '-EncodedCommand', powershellEncodedCommand(spare)],
        cwd: cwd || home,
        env,
      };
    }
    case 'cmd': {
      const userPrompt = env['PROMPT'] || '$P$G';
      env['PROMPT'] = CMD_PROMPT_PREFIX + userPrompt + CMD_PROMPT_SUFFIX;
      return { file: process.env['ComSpec'] || 'cmd.exe', args: [], cwd: cwd || home, env };
    }
    case 'wsl': {
      // The bootstrap cds into LANTERM_CWD itself (falling back to ~) because `wsl --cd` fails hard
      // when a saved folder no longer exists.
      env['LANTERM_SI'] = integrationDir();
      env['LANTERM_CWD'] = cwd;
      env['WSLENV'] = [env['WSLENV'], 'LANTERM_SI/p', 'LANTERM_CWD/u'].filter(Boolean).join(':');
      return {
        file: 'wsl.exe',
        args: ['-d', shell.distro, '--cd', '~', '--exec', 'sh', '-c', '. "$LANTERM_SI/wsl-bootstrap.sh"'],
        cwd: home,
        env,
      };
    }
  }
}

/** Converts an OSC 7 payload (file://host/path) into a path in the shell's own convention. */
export function parseOsc7(payload: string, shell: ShellKind): string | null {
  const m = /^file:\/\/[^/]*(\/.*)$/.exec(payload);
  if (!m) return null;
  let path = m[1]!;
  if (/%[0-9a-fA-F]{2}/.test(path)) {
    try {
      path = decodeURIComponent(path);
    } catch {
      // keep raw
    }
  }
  if (shell.type === 'wsl') return path;
  if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1);
  path = path.replace(/\//g, '\\');
  if (/^[A-Za-z]:$/.test(path)) path += '\\';
  return path;
}
