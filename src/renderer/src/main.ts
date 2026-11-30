import { mount } from 'svelte';
import '@xterm/xterm/css/xterm.css';
import './app.css';
import App from './App.svelte';
import * as store from './lib/store.svelte';
import * as terminals from './lib/terminals';

// Debug/test handle (used by scripts/e2e-cdp.mjs). Read-only helpers + the store.
(window as unknown as Record<string, unknown>)['__myterm'] = {
  store,
  text(paneId: string): string {
    const t = terminals.get(paneId)?.term;
    if (!t) return '';
    const b = t.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
    return lines.join('\n').trimEnd();
  },
};

mount(App, { target: document.getElementById('app')! });
