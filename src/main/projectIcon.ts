// A project's icon, shown in the sidebar instead of a color dot. Set either by picking an image
// ("Set icon…" in the project menu) or by running `latm set-icon` in one of its panes, which
// searches that folder for a favicon / app icon / logo.
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, parse, relative } from 'node:path';
import { homedir } from 'node:os';
import { dialog, nativeImage, type BrowserWindow, type OpenDialogOptions } from 'electron';
import type { IconLookup, IconResult, ShellKind } from '@shared/types';

/** Checked in a folder, in order. The first usable one wins. */
const CANDIDATES = [
  'favicon.svg',
  'favicon.ico',
  'favicon.png',
  'public/favicon.svg',
  'public/favicon.ico',
  'public/favicon.png',
  'static/favicon.svg',
  'static/favicon.ico',
  'static/favicon.png',
  'app/favicon.ico',
  'app/icon.svg',
  'app/icon.png',
  'src/app/favicon.ico',
  'src/app/icon.svg',
  'src/app/icon.png',
  'src/favicon.svg',
  'src/favicon.ico',
  'src/favicon.png',
  'web/favicon.ico',
  'web/favicon.png',
  'assets/favicon.svg',
  'assets/favicon.ico',
  'assets/favicon.png',
  'icon.svg',
  'icon.png',
  'logo.svg',
  'logo.png',
  'resources/icon.svg',
  'resources/icon.png',
  'build/icon.png',
  'assets/icon.svg',
  'assets/icon.png',
  'assets/logo.svg',
  'assets/logo.png',
  'public/logo.svg',
  'public/logo.png',
  '.github/logo.svg',
  '.github/logo.png',
];

/** Folders walked up from the cwd looking for the repository root. */
const MAX_LEVELS = 6;
/** Subfolders of the project that are never a sub-project (output, dependencies, archives). */
const SKIP_SUBDIRS = new Set(['node_modules', 'target', 'dist', 'out', 'build', 'release', 'coverage', 'vendor', 'archive', 'tmp', 'temp']);
/** Monorepo folders whose children are the sub-projects. */
const NESTED_SUBDIRS = new Set(['apps', 'packages']);
const MAX_SUBDIRS = 60;
const MAX_SVG_BYTES = 64 * 1024;
const MAX_RASTER_BYTES = 2 * 1024 * 1024;
const ICON_PX = 32;

/** A folder as a Windows path; WSL paths outside /mnt go through \\wsl.localhost\<distro>. */
export function windowsDir(l: IconLookup): string | null {
  if (!l.cwd) return null;
  if (l.shell.type !== 'wsl') return l.cwd;
  const m = /^\/mnt\/([a-z])(?:\/(.*))?$/.exec(l.cwd);
  if (m) return `${m[1]!.toUpperCase()}:\\${(m[2] ?? '').replace(/\//g, '\\')}`;
  if (!l.cwd.startsWith('/')) return null;
  return `\\\\wsl.localhost\\${l.shell.distro}${l.cwd.replace(/\//g, '\\')}`;
}

/** The home folder (Windows or WSL) or a drive root: too broad to be a project. */
function tooBroad(dir: string): boolean {
  const d = dir.replace(/\\+$/, '').toLowerCase();
  return (
    parse(dir).root === dir ||
    d === homedir().toLowerCase() ||
    /^\\\\wsl\.localhost\\[^\\]+(\\home\\[^\\]+|\\root)?$/.test(d)
  );
}

/** The file as a small data URL, or null if it isn't a usable image. */
async function toDataUrl(file: string): Promise<string | null> {
  try {
    const s = await stat(file);
    if (!s.isFile()) return null;
    if (extname(file).toLowerCase() === '.svg') {
      if (s.size > MAX_SVG_BYTES) return null;
      const svg = await readFile(file);
      // Shown through <img>, where SVG scripts never run.
      return `data:image/svg+xml;base64,${svg.toString('base64')}`;
    }
    if (s.size > MAX_RASTER_BYTES) return null;
    const img = nativeImage.createFromPath(file); // PNG / ICO / JPEG
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const scale = ICON_PX / Math.max(width, height);
    const small = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' }) : img;
    return small.toDataURL();
  } catch {
    return null;
  }
}

type Listing = Map<string, { name: string; dir: boolean }>;

/**
 * Folder listings, each folder read once (one round trip over \\wsl.localhost instead of a
 * stat per candidate). Names are matched case-insensitively.
 */
class Listings {
  private cache = new Map<string, Promise<Listing>>();

  list(dir: string): Promise<Listing> {
    let p = this.cache.get(dir);
    if (!p) {
      p = readdir(dir, { withFileTypes: true })
        .then((ents): Listing => new Map(ents.map((e) => [e.name.toLowerCase(), { name: e.name, dir: e.isDirectory() }])))
        .catch((): Listing => new Map());
      this.cache.set(dir, p);
    }
    return p;
  }

  /** The real path of `rel` (a/b/c) under dir, if it exists. */
  async resolve(dir: string, rel: string): Promise<string | null> {
    let cur = dir;
    for (const seg of rel.split('/')) {
      const hit = (await this.list(cur)).get(seg.toLowerCase());
      if (!hit) return null;
      cur = join(cur, hit.name);
    }
    return cur;
  }

  async subdirs(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const e of [...(await this.list(dir)).values()].sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.dir || e.name.startsWith('.') || SKIP_SUBDIRS.has(e.name.toLowerCase())) continue;
      out.push(join(dir, e.name));
    }
    return out;
  }
}

/** The icon file as shown to the user: relative to the project, with forward slashes. */
function shown(root: string, file: string): string {
  return (relative(root, file) || file).split('\\').join('/');
}

/** The first candidate (in CANDIDATES order) that is a usable image in any of these folders. */
async function firstIcon(ls: Listings, dirs: string[]): Promise<{ url: string; file: string } | null> {
  for (const c of CANDIDATES) {
    for (const d of dirs) {
      const file = await ls.resolve(d, c);
      if (!file) continue;
      const url = await toDataUrl(file);
      if (url) return { url, file };
    }
  }
  return null;
}

/**
 * `latm set-icon`: the project's icon for a pane at `cwd`. Looks in the cwd, then up to the
 * repository root (the folder with .git), then one level into the project's subfolders
 * (monorepos: ui/, web/, apps/*, packages/*).
 */
export async function findIcon(cwd: string): Promise<IconResult> {
  if (tooBroad(cwd)) return { error: 'Run it inside a project folder (not your home folder).' };
  const ls = new Listings();
  const walked: string[] = [];
  let root = cwd;
  for (let dir = cwd, level = 0; level < MAX_LEVELS && !tooBroad(dir); level++) {
    walked.push(dir);
    if ((await ls.list(dir)).has('.git')) {
      root = dir;
      break;
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  // No repository found: root stays the cwd itself (don't search the folders above it).
  for (const dir of walked) {
    const hit = await firstIcon(ls, [dir]);
    if (hit) return { icon: hit.url, file: shown(root, hit.file) };
    if (dir === root) break;
  }
  const subs: string[] = [];
  for (const d of await ls.subdirs(root)) {
    const name = d.slice(d.lastIndexOf('\\') + 1).toLowerCase();
    if (NESTED_SUBDIRS.has(name)) subs.push(...(await ls.subdirs(d)));
    else subs.push(d);
  }
  const hit = await firstIcon(ls, subs.slice(0, MAX_SUBDIRS));
  if (hit) return { icon: hit.url, file: shown(root, hit.file) };
  return { error: 'No favicon, app icon or logo found in this project.' };
}

/**
 * "Set icon…": the user picks an image, starting in the project's first folder.
 * Returns the icon as a data URL, or null if cancelled (an unusable file is reported in a dialog).
 */
export async function pickIcon(win: BrowserWindow | null, folders: IconLookup[]): Promise<string | null> {
  const start = folders.map(windowsDir).find((d): d is string => !!d);
  const opts: OpenDialogOptions = {
    title: 'Choose project icon',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['svg', 'png', 'ico', 'jpg', 'jpeg'] }],
    ...(start ? { defaultPath: start } : {}),
  };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  const file = res.filePaths[0];
  if (res.canceled || !file) return null;
  const url = await toDataUrl(file);
  if (!url) {
    const msg = {
      type: 'warning' as const,
      title: 'Lanterm',
      message: "This image can't be used as an icon.",
      detail: 'Pick a PNG, ICO or JPEG file, or an SVG under 64 KB.',
    };
    if (win) await dialog.showMessageBox(win, msg);
    else await dialog.showMessageBox(msg);
  }
  return url;
}

/**
 * "New project from folder…": a folder dialog. A folder inside WSL (\\wsl.localhost\<distro>\… or
 * \\wsl$\…) opens in that distro with its Linux path; anything else in the default shell.
 */
export async function pickProjectFolder(win: BrowserWindow | null): Promise<{ name: string; cwd: string; shell: ShellKind | null } | null> {
  const opts: OpenDialogOptions = { title: 'New project from folder', properties: ['openDirectory'] };
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  const dir = res.filePaths[0];
  if (res.canceled || !dir) return null;
  const wsl = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)(\\.*)?$/i.exec(dir);
  if (wsl) {
    const cwd = (wsl[2] ?? '\\').replace(/\\/g, '/').replace(/(.)\/$/, '$1');
    return { name: cwd === '/' ? wsl[1]! : cwd.split('/').pop()!, cwd, shell: { type: 'wsl', distro: wsl[1]! } };
  }
  return { name: parse(dir).base || dir, cwd: dir, shell: null };
}
