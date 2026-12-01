// Renders the app icon SVGs to the PNGs Electron / electron-builder use.
// resources/icon.svg -> resources/icon.png (512px), resources/tray.svg -> tray.png (32) + tray@2x.png (64).
// Usage (Windows): node scripts/gen-icon.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const res = (f) => new URL(`../resources/${f}`, import.meta.url);
function render(svg, out, px) {
  const png = new Resvg(readFileSync(res(svg)), { fitTo: { mode: 'width', value: px } }).render().asPng();
  writeFileSync(res(out), png);
  console.log(`${out} ${px}px`);
}
render('icon.svg', 'icon.png', 512);
render('tray.svg', 'tray.png', 32);
render('tray.svg', 'tray@2x.png', 64);
