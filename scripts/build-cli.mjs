// Builds the `latm` CLI (cli/, Go) into resources/shell-integration/bin/latm.exe and an identical
// lanterm.exe (copies, not a .cmd wrapper: no cmd.exe startup, no quoting surprises).
// Usage: node scripts/build-cli.mjs [--required]
// Without Go installed it warns and skips (the app still runs, without `latm`); --required (CI,
// `pnpm dist`) fails instead. Works from WSL too (cross-compiles with GOOS=windows).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const required = process.argv.includes('--required');
const outDir = join(root, 'resources', 'shell-integration', 'bin');

function findGo() {
  const candidates = [process.env.GO, 'go'];
  if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, 'Programs', 'go', 'bin', 'go.exe'));
  if (process.env.ProgramFiles) candidates.push(join(process.env.ProgramFiles, 'Go', 'bin', 'go.exe'));
  for (const go of candidates) {
    if (!go || (go !== 'go' && !existsSync(go))) continue;
    try {
      execFileSync(go, ['version'], { stdio: 'ignore' });
      return go;
    } catch {
      // try the next one
    }
  }
  return null;
}

const go = findGo();
if (!go) {
  const msg = 'Go is not installed (https://go.dev/dl), so the `latm` CLI was not built.';
  if (required) {
    console.error(`[build-cli] ${msg}`);
    process.exit(1);
  }
  console.warn(`[build-cli] warning: ${msg} Lanterm works without it.`);
  process.exit(0);
}

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
const exe = join(outDir, 'latm.exe');
execFileSync(go, ['build', '-trimpath', '-ldflags', `-s -w -X main.version=${version}`, '-o', exe, '.'], {
  cwd: join(root, 'cli'),
  stdio: 'inherit',
  env: { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' },
});
copyFileSync(exe, join(outDir, 'lanterm.exe'));
console.log(`[build-cli] latm ${version} -> ${exe} (+ lanterm.exe)`);
