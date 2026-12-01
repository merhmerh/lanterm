// Installed monospace fonts, for the Settings font picker.
// Families come from the Local Font Access API (granted by default in Electron); a family counts
// as monospace when narrow and wide glyphs measure the same. A missing family falls back to
// `serif` (proportional), so it can't pass by accident.

let cache: Promise<string[]> | null = null;

export function monospaceFonts(): Promise<string[]> {
  cache ??= load().catch(() => []);
  return cache;
}

async function load(): Promise<string[]> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
  if (!q) return [];
  const families = [...new Set((await q()).map((f) => f.family))].filter((f) => f && !f.startsWith('@'));
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [];
  const isMono = (family: string) => {
    ctx.font = `32px "${family.replace(/"/g, '')}", serif`;
    const a = ctx.measureText('iiiiiiiiii').width;
    const b = ctx.measureText('WWWWWWWWWW').width;
    const c = ctx.measureText('0O1lI.,:;m').width;
    return a > 0 && Math.abs(a - b) < 0.5 && Math.abs(a - c) < 0.5;
  };
  return families.filter(isMono).sort((x, y) => x.localeCompare(y, undefined, { sensitivity: 'base' }));
}
