import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ShellOption } from '@shared/types';

export function pwshPath(): string | null {
  const candidates = [
    join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe'),
    join(process.env['LOCALAPPDATA'] ?? '', 'Microsoft', 'WindowsApps', 'pwsh.exe'),
  ];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

function listWslDistros(): Promise<string[]> {
  return new Promise((resolve) => {
    execFile('wsl.exe', ['-l', '-q'], { encoding: 'buffer', windowsHide: true, timeout: 8000 }, (err, stdout) => {
      if (err) return resolve([]);
      // wsl.exe writes UTF-16LE.
      const text = stdout.toString('utf16le').replace(/\0/g, '');
      const names = text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !/^docker-desktop(-data)?$/i.test(s));
      resolve(names);
    });
  });
}

let cached: Promise<ShellOption[]> | null = null;

/**
 * Shells offered in the UI: PowerShell 7 (or Windows PowerShell 5.1 only when 7 isn't installed),
 * cmd, WSL distros. Cached. Existing panes on Windows PowerShell keep working either way.
 */
export function listShells(): Promise<ShellOption[]> {
  cached ??= listWslDistros().then((distros) => {
    const out: ShellOption[] = [];
    if (pwshPath()) out.push({ label: 'PowerShell', shell: { type: 'powershell', exe: 'pwsh' } });
    else out.push({ label: 'Windows PowerShell', shell: { type: 'powershell', exe: 'powershell' } });
    out.push({ label: 'Command Prompt', shell: { type: 'cmd' } });
    for (const d of distros) out.push({ label: d, shell: { type: 'wsl', distro: d } });
    return out;
  });
  return cached;
}
