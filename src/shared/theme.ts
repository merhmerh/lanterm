// User colors (Settings → Colors). A few base colors; every other UI shade is derived from them,
// so a light background gets light panels and borders too. Shared: main colors the native title bar.

export interface ThemeColors {
  accent?: string;
  background?: string;
  sidebar?: string;
  text?: string;
}
export type ThemeKey = keyof ThemeColors;

/** Must match app.css :root. */
export const THEME_DEFAULTS: Required<ThemeColors> = {
  accent: '#0e7ad3',
  background: '#1e1e1e',
  sidebar: '#181818',
  text: '#cccccc',
};
/** The native title bar's default (= --header-bg). */
const HEADER_DEFAULT = '#252526';

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** `a` moved toward `b` by `t` (0..1), as #rrggbb. */
function mix(a: string, b: string, t: number): string {
  const ch = (s: string, i: number) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0'))
      .join('')
  );
}

/** CSS custom properties for the overridden colors. Empty when nothing is overridden (app.css applies). */
export function themeVars(c: ThemeColors): Record<string, string> {
  const out: Record<string, string> = {};
  if (c.accent) {
    out['--accent'] = c.accent;
    out['--accent-bg'] = mix(c.accent, '#000000', 0.55);
  }
  if (c.background || c.text) {
    const bg = c.background ?? THEME_DEFAULTS.background;
    const fg = c.text ?? THEME_DEFAULTS.text;
    // Shades step from the background toward the text color (works for dark and light themes).
    const step = (t: number) => mix(bg, fg, t);
    Object.assign(out, {
      '--bg': bg,
      '--fg': fg,
      '--header-bg': step(0.04),
      '--menu-bg': step(0.04),
      '--tooltip-bg': step(0.09),
      '--input-bg': step(0.11),
      '--hover-bg': step(0.08),
      '--selected-bg': step(0.14),
      '--border': step(0.075),
      '--border-strong': step(0.22),
      '--border-hover': step(0.34),
      '--muted': step(0.63),
    });
  }
  const sidebar = c.sidebar ?? (c.background ? mix(c.background, '#000000', 0.2) : undefined);
  if (sidebar) out['--sidebar-bg'] = sidebar;
  return out;
}

/** Native title bar overlay (Windows min/max/close): matches the pane header row. */
export function titleBarColors(c: ThemeColors): { color: string; symbolColor: string } {
  const v = themeVars(c);
  return { color: v['--header-bg'] ?? HEADER_DEFAULT, symbolColor: v['--fg'] ?? THEME_DEFAULTS.text };
}
