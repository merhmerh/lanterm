// Browser-only UI preview with a mocked backend (see mock.ts). Not part of the app build.
// Build (Windows):  pnpm exec vite build --config scripts/ui-preview/vite.config.mjs  -> .tmp/ui-preview
// Then serve that folder with any static server and open /?n=14 (n = number of projects).
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const here = import.meta.dirname;
export default defineConfig({
  root: here,
  base: './',
  resolve: { alias: { '@shared': resolve(here, '../../src/shared') } },
  plugins: [svelte({ configFile: false })],
  build: { outDir: resolve(here, '../../.tmp/ui-preview'), emptyOutDir: true, minify: false },
  server: { port: 5199, fs: { allow: [resolve(here, '../..')] } },
});
