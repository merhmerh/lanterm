import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

/** The app was called "myterm" before it was renamed to Lanterm; its data lived in %APPDATA%\myterm. */
const LEGACY_DIR_NAME = 'myterm';
const FILES = ['state.json.bak', 'state.json']; // state.json last: its presence marks the copy as done

/**
 * One-time carry-over of the saved layout from the pre-rename data folder. Copies (never moves)
 * so the old folder stays as a fallback; only runs when the new folder has no state.json yet,
 * so existing Lanterm state is never overwritten. Never throws.
 */
export function migrateLegacyData(appDataDir: string, dataDir: string): void {
  try {
    const oldDir = join(appDataDir, LEGACY_DIR_NAME);
    if (existsSync(join(dataDir, 'state.json')) || !existsSync(join(oldDir, 'state.json'))) return;
    mkdirSync(dataDir, { recursive: true });
    for (const name of FILES) {
      const from = join(oldDir, name);
      if (!existsSync(from)) continue;
      // Copy to a temp name, then rename, so a crash mid-copy never leaves a half-written state.json.
      const tmp = join(dataDir, name + '.migrating');
      copyFileSync(from, tmp);
      renameSync(tmp, join(dataDir, name));
    }
    console.log(`[state] carried over saved state from ${oldDir}`);
  } catch (err) {
    console.error('[state] could not carry over state from the old myterm folder', err);
  }
}
