// Settings → "Make latm available in other terminals": adds/removes Lanterm's command folder
// (resources/shell-integration/bin) on the user PATH (HKCU\Environment). Panes don't need it — their
// PATH always has the folder. The registry value keeps its type (REG_EXPAND_SZ stays expandable), and
// Windows is told the environment changed so new terminals see it. WSL appends the Windows PATH, so
// new WSL terminals get `latm` too.
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { integrationDir } from '../shellIntegration';

export function cliDir(): string {
  return join(integrationDir(), 'bin');
}

const norm = (p: string) => p.trim().replace(/[\\/]+$/, '').toLowerCase();

function run(file: string, args: string[], env?: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 20_000, env: { ...process.env, ...env } }, (err, stdout, stderr) =>
      err ? reject(new Error(stderr || err.message)) : resolve(stdout),
    );
  });
}

export async function cliOnPath(): Promise<boolean> {
  let out: string;
  try {
    out = await run('reg.exe', ['query', 'HKCU\\Environment', '/v', 'Path']);
  } catch {
    return false; // no user Path at all
  }
  const m = /^\s*Path\s+REG_\w+\s+(.*)$/im.exec(out);
  const dir = norm(cliDir());
  return !!m && m[1]!.split(';').some((p) => norm(p) === dir);
}

const SET_SCRIPT = `
$ErrorActionPreference = 'Stop'
$dir = $env:LANTERM_BIN.TrimEnd('\\')
$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$has = $k.GetValueNames() -contains 'Path'
$cur = if ($has) { $k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) } else { '' }
$kind = if ($has) { $k.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
$parts = @($cur -split ';' | Where-Object { $_ -and ($_.TrimEnd('\\') -ne $dir) })
if ($env:LANTERM_ON -eq '1') { $parts += $dir }
$k.SetValue('Path', ($parts -join ';'), $kind)
$k.Close()
# Broadcasts WM_SETTINGCHANGE "Environment" (Explorer and new terminals pick up the new PATH).
[Environment]::SetEnvironmentVariable('LANTERM_PATH_CHANGED', $null, 'User')
`;

export async function setCliOnPath(on: boolean): Promise<boolean> {
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SET_SCRIPT], {
    LANTERM_BIN: cliDir(),
    LANTERM_ON: on ? '1' : '0',
  });
  return cliOnPath();
}
