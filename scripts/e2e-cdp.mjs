// Dev helper: launch the built app with a throwaway data dir and drive it over the Chrome
// DevTools Protocol. Usage (Windows): node scripts/e2e-cdp.mjs <stepsFile.mjs> <outDir> [dataDir]
// The steps module exports `default async ({ evaluate, screenshot, sleep }) => {}`.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [stepsFile, outDir = 'e2e-out', dataDir = join(process.env.TEMP ?? '.', 'lanterm-e2e')] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const port = 9333;
// LANTERM_EXE=release/win-unpacked/Lanterm.exe tests the packaged app instead of the dev build.
const exe = process.env.LANTERM_EXE ? resolve(process.env.LANTERM_EXE) : resolve('node_modules/electron/dist/electron.exe');
const args = process.env.LANTERM_EXE ? [] : ['.'];
const child = spawn(exe, [...args, `--remote-debugging-port=${port}`], {
  env: { ...process.env, LANTERM_DATA_DIR: dataDir },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
child.stdout.on('data', (d) => (log += d));
child.stderr.on('data', (d) => (log += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(250);
  }
  throw new Error('no CDP target');
}

const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const consoleLines = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    consoleLines.push(`[${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleLines.push('[exception] ' + JSON.stringify(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text));
  }
});
const call = (method, params = {}) =>
  new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => {
      pending.delete(i);
      rej(new Error(`CDP ${method} timed out`));
    }, 20000);
    pending.set(i, (msg) => {
      clearTimeout(t);
      res(msg);
    });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
await call('Runtime.enable');
const evaluate = async (expr) => {
  console.log('> ' + expr.slice(0, 100).replace(/\s+/g, ' '));
  const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description));
  return r.result?.result?.value;
};
const screenshot = async (name) => {
  const r = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name + '.png'), Buffer.from(r.result.data, 'base64'));
};
let failed = false;
try {
  const steps = (await import(pathToFileURL(resolve(stepsFile)).href)).default;
  await steps({ evaluate, screenshot, sleep, call });
} catch (err) {
  failed = true;
  console.error('STEP FAILED:', err);
}
console.log('--- renderer console ---\n' + consoleLines.join('\n'));
console.log('--- main log ---\n' + log.slice(-3000));
child.kill();
process.exit(failed ? 1 : 0);
