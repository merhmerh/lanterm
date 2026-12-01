<script lang="ts">
  // Settings page: covers the terminal area (the sidebar stays usable). Changes apply live.
  import { onMount } from 'svelte';
  import { sameShell, shellLabel } from '@shared/types';
  import { askConfirm, store, ui } from '../lib/store.svelte';
  import { allPanes } from '../lib/tree';
  import { monospaceFonts } from '../lib/fonts';
  import Icon from './Icon.svelte';

  // Installed monospace fonts by plain name; the CSS font stack is built here.
  const stackFor = (name: string) => `'${name.replace(/'/g, '')}', Consolas, 'Courier New', monospace`;
  /** First family of a CSS font stack, unquoted. */
  const primaryFont = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');

  const s = $derived(ui().settings);
  const current = $derived(primaryFont(s.fontFamily));
  let fonts = $state<string[] | null>(null);
  void monospaceFonts().then((f) => (fonts = f));
  // Always offer the current font, even if it isn't detected (e.g. uninstalled since).
  const options = $derived(fonts === null ? [current] : fonts.includes(current) ? fonts : [current, ...fonts]);
  const defaultShellIndex = $derived(store.shells.findIndex((o) => sameShell(o.shell, s.defaultShell)));
  let page: HTMLElement;

  function close() {
    store.settingsOpen = false;
  }

  function setSize(n: number) {
    s.fontSize = Math.max(8, Math.min(32, Math.round(n)));
  }

  async function quit() {
    const ids = ui().projects.filter((p) => store.awake[p.id]).flatMap((p) => allPanes(p.root).map((x) => x.id));
    if (ids.length && (await window.myterm.pty.busy(ids))) {
      askConfirm({
        title: 'Quit myterm?',
        message: 'Commands are still running in some terminals. Quitting will stop them. Your layout is saved either way.',
        confirmLabel: 'Quit',
        danger: true,
        onconfirm: () => window.myterm.app.quit(),
      });
    } else window.myterm.app.quit();
  }

  onMount(() => {
    page.querySelector<HTMLElement>('#font-select')?.focus();
    // Changes apply and save immediately (state is persisted on every change), so there is no Save/Done.
  });
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !store.confirm && close()} />

<section class="settings" aria-label="Settings" bind:this={page}>
  <header class="drag">
    <Icon name="gear" />
    <h1>Settings</h1>
    <span class="spacer"></span>
    <button class="icon" title="Close settings" aria-label="Close settings" onclick={close}><Icon name="close" /></button>
  </header>

  <div class="scroll">
    <div class="content">
      <h2>Appearance</h2>
      <div class="card">
        <div class="row">
          <label for="font-select">Font</label>
          <select id="font-select" value={current} onchange={(e) => (s.fontFamily = stackFor(e.currentTarget.value))}>
            {#each options as f (f)}<option value={f}>{f}</option>{/each}
          </select>
        </div>
        <div class="row">
          <span class="label" id="size-label">Font size</span>
          <div class="stepper" role="group" aria-labelledby="size-label">
            <button class="text" aria-label="Smaller" onclick={() => setSize(s.fontSize - 1)}>−</button>
            <input type="number" min="8" max="32" aria-label="Font size" value={s.fontSize} onchange={(e) => setSize(Number(e.currentTarget.value))} />
            <button class="text" aria-label="Bigger" onclick={() => setSize(s.fontSize + 1)}>+</button>
          </div>
        </div>
        <div class="preview" style:font-family={s.fontFamily} style:font-size="{s.fontSize}px">
          <span class="ps">PS C:\projects&gt;</span> git status<br />
          On branch main · 0O 1lI {'{}'} [] =&gt; !=
        </div>
      </div>

      <h2>Terminals</h2>
      <div class="card">
        <div class="row">
          <label for="shell-select">Shell for new projects</label>
          <select
            id="shell-select"
            value={defaultShellIndex}
            onchange={(e) => {
              const o = store.shells[Number(e.currentTarget.value)];
              if (o) s.defaultShell = $state.snapshot(o.shell);
            }}
          >
            {#if defaultShellIndex < 0}<option value={-1}>{shellLabel(s.defaultShell)}</option>{/if}
            {#each store.shells as o, i (i)}<option value={i}>{o.label}</option>{/each}
          </select>
        </div>
      </div>

      <h2>Startup</h2>
      <div class="card">
        <label class="row check">
          <span>Start with Windows</span>
          <input type="checkbox" class="switch" bind:checked={s.startWithWindows} />
        </label>
      </div>

      <div class="footer">
        <button class="text danger" onclick={quit}>Quit application</button>
      </div>
    </div>
  </div>
</section>

<style>
  .settings {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    user-select: none;
  }
  header {
    flex: none;
    box-sizing: border-box;
    height: var(--titlebar-h);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 calc(var(--wco-right) + 10px) 0 16px;
    background: var(--header-bg);
    /* Inset line instead of a border: keeps the full 34px for centring, so icons land on whole pixels. */
    box-shadow: inset 0 -1px 0 var(--border);
    color: var(--muted);
  }
  h1 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--fg);
  }
  .spacer {
    flex: 1;
  }
  header .icon {
    width: 26px;
    height: 26px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .content {
    max-width: 640px;
    margin: 0 auto;
    padding: 20px 24px 32px;
  }
  h2 {
    margin: 18px 0 8px 2px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }
  h2:first-child {
    margin-top: 0;
  }
  .card {
    background: var(--header-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 48px;
    padding: 6px 16px;
    box-sizing: border-box;
    color: var(--fg);
  }
  .row + .row {
    border-top: 1px solid var(--border);
  }
  .check {
    cursor: pointer;
  }
  select,
  input[type='number'] {
    padding: 5px 8px;
    font: inherit;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    outline: none;
  }
  select {
    width: 260px;
    max-width: 55%;
  }
  select:focus,
  input:focus-visible {
    border-color: var(--accent);
  }
  .stepper {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .stepper input {
    width: 56px;
    text-align: center;
  }
  .stepper .text {
    width: 14px;
    justify-content: center;
  }
  .preview {
    border-top: 1px solid var(--border);
    padding: 14px 16px;
    background: var(--bg);
    color: var(--fg);
    font-weight: 400;
    line-height: 1.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ps {
    color: #6fbf73;
  }
  /* Toggle switch. */
  .switch {
    appearance: none;
    position: relative;
    flex: none;
    width: 36px;
    height: 20px;
    margin: 0;
    border-radius: 10px;
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    cursor: pointer;
    transition: background 0.12s;
  }
  .switch::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--muted);
    transition: transform 0.12s;
  }
  .switch:checked {
    background: var(--accent);
    border-color: var(--accent);
  }
  .switch:checked::after {
    background: #fff;
    transform: translateX(16px);
  }
  .switch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .footer {
    margin-top: 24px;
    display: flex;
    justify-content: flex-end;
  }
</style>
