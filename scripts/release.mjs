// Cut a release: bump package.json, commit, tag vX.Y.Z and push. The tag triggers
// .github/workflows/release.yml, which builds the installer and publishes the GitHub release
// that installed copies auto-update from.
//
// Usage: pnpm release <patch|minor|major|X.Y.Z>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

const arg = process.argv[2];
if (!arg) fail('Usage: pnpm release <patch|minor|major|X.Y.Z>');
if (git('status', '--porcelain')) fail('Working tree is not clean. Commit or stash first.');
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') fail('Release from main.');
git('fetch', '--quiet', 'origin', 'main');
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) fail('main is not in sync with origin/main.');

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const [ma, mi, pa] = pkg.version.split('.').map(Number);
const next =
  arg === 'major' ? `${ma + 1}.0.0`
  : arg === 'minor' ? `${ma}.${mi + 1}.0`
  : arg === 'patch' ? `${ma}.${mi}.${pa + 1}`
  : /^\d+\.\d+\.\d+$/.test(arg) ? arg
  : fail(`Not a version: ${arg}`);
const tag = `v${next}`;
if (git('tag', '--list', tag)) fail(`${tag} already exists.`);

writeFileSync('package.json', readFileSync('package.json', 'utf8').replace(`"version": "${pkg.version}"`, `"version": "${next}"`));
git('commit', '--quiet', '-am', `Release ${tag}`);
git('tag', '-a', tag, '-m', `Lanterm ${next}`);
git('push', '--quiet', '--atomic', 'origin', 'main', tag);
console.log(`Pushed ${tag}. GitHub Actions is building the release:\n  https://github.com/merhmerh/lanterm/actions`);
