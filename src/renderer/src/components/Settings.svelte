<script lang="ts">
  import { onMount } from 'svelte';
  import { sameShell, shellLabel } from '@shared/types';
  import { askConfirm, store, ui } from '../lib/store.svelte';
  import { allPanes } from '../lib/tree';
  import Icon from './Icon.svelte';

  // Plain font names in the UI; the CSS font stack is built here.
  const FONTS = ['Cascadia Mono', 'Cascadia Code', 'Consolas', 'JetBrains Mono', 'Fira Code', 'Courier New', 'Lucida Console'];
  const stackFor = (name: string) => `'${name.replace(/'/g, '')}', Consolas, 'Courier New', monospace`;
  /** First family of a CSS font stack, unquoted. */
  const primaryFont = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');

  const s = $derived(ui().settings);
  const current = $derived(primaryFont(s.fontFamily));
  let other = $state(!FONTS.includes(primaryFont(ui().settings.fontFamily)));
  let otherInput = $state(FONTS.includes(primaryFont(ui().settings.fontFamily)) ? '' : primaryFont(ui().settings.fontFamily));
  let dialog: HTMLDivElement;

  function close() {
    store.settingsOpen = false;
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

  function pickFont(v: string) {
    if (v === '__other') {
      other = true;
      return;
    }
    other = false;
    s.fontFamily = stackFor(v);
  }

  onMount(() => {
    const restore = document.activeElement as HTMLElement | null;
    dialog.querySelector<HTMLElement>('#font-select')?.focus();
    return () => restore?.focus?.();
  });

  function onKey(e: KeyboardEvent) {
    if (store.confirm) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'Tab') {
      const list = [...dialog.querySelectorAll<HTMLElement>('button, input, select')].filter((el) => !el.hasAttribute('disabled'));
      const i = list.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
    }
  }

  function setSize(n: number) {
    s.fontSize = Math.max(8, Math.min(32, Math.round(n)));
  }

  const defaultShellIndex = $derived(store.shells.findIndex((o) => sameShell(o.shell, s.defaultShell)));
</script>

<svelte:window onkeydown={onKey} />

<div class="backdrop" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-label="Settings" bind:this={dialog}>
    <div class="head">
      <h2>Settings</h2>
      <button class="icon" title="Close" onclick={close}><Icon name="close" /></button>
    </div>

    <div class="field">
      <label for="font-select">Font</label>
      <select id="font-select" value={other ? '__other' : current} onchange={(e) => pickFont(e.currentTarget.value)}>
        {#each FONTS as f (f)}<option value={f}>{f}</option>{/each}
        <option value="__other">Other installed font…</option>
      </select>
      {#if other}
        <input
          placeholder="Font name, e.g. Hack"
          aria-label="Other font name"
          bind:value={otherInput}
          onchange={() => {
            if (otherInput.trim()) s.fontFamily = stackFor(otherInput.trim());
          }}
        />
      {/if}
      <div class="sample" style:font-family={s.fontFamily}>PS C:\&gt; echo "0O 1lI {'{}'} =&gt;"</div>
    </div>

    <div class="field">
      <span>Font size</span>
      <div class="stepper">
        <button class="text" onclick={() => setSize(s.fontSize - 1)}>−</button>
        <input type="number" min="8" max="32" value={s.fontSize} onchange={(e) => setSize(Number(e.currentTarget.value))} />
        <button class="text" onclick={() => setSize(s.fontSize + 1)}>+</button>
      </div>
    </div>

    <label class="field">
      <span>Shell for new projects</span>
      <select
        value={defaultShellIndex}
        onchange={(e) => {
          const o = store.shells[Number(e.currentTarget.value)];
          if (o) s.defaultShell = $state.snapshot(o.shell);
        }}
      >
        {#if defaultShellIndex < 0}<option value={-1}>{shellLabel(s.defaultShell)}</option>{/if}
        {#each store.shells as o, i (i)}<option value={i}>{o.label}</option>{/each}
      </select>
    </label>

    <label class="check">
      <input type="checkbox" bind:checked={s.copyOnSelect} />
      <span>Copy text as soon as it is selected</span>
    </label>

    <label class="check">
      <input type="checkbox" bind:checked={s.startWithWindows} />
      <span>Start with Windows (hidden in the tray)</span>
    </label>

    <p class="note">
      Closing the window (✕) keeps myterm running in the tray. Your projects, splits, shells and folders are saved automatically.
    </p>

    <div class="actions">
      <button class="text danger" onclick={quit}>Quit myterm</button>
      <button class="primary" onclick={close}>Done</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    /* Below the top row: it stays a working title bar (drag, window buttons) while a dialog is open. */
    inset: var(--titlebar-h) 0 0 0;
    -webkit-app-region: no-drag;
    z-index: 50;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .dialog {
    width: 420px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - var(--titlebar-h) - 24px);
    overflow-y: auto;
    box-sizing: border-box;
    padding: 0 18px;
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head {
    position: sticky;
    top: 0;
    z-index: 1;
    padding: 16px 0 4px;
    background: var(--menu-bg);
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .sample {
    padding: 6px 8px;
    border-radius: 4px;
    background: var(--bg);
    border: 1px solid var(--border);
    font-size: 13px;
    color: var(--fg);
  }
  .field > label,
  .field > span {
    color: var(--muted);
    font-size: 12px;
  }
  input,
  select {
    padding: 5px 7px;
    font: inherit;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-radius: 4px;
    outline: none;
  }
  input:focus,
  select:focus {
    border-color: var(--accent);
  }
  .stepper {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .stepper input {
    width: 60px;
    text-align: center;
  }
  .check {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .actions {
    position: sticky;
    bottom: 0;
    padding: 8px 0 16px;
    background: var(--menu-bg);
    /* Hints that content continues above when the dialog scrolls in short windows. */
    box-shadow: 0 -10px 12px -8px rgba(0, 0, 0, 0.6);
    display: flex;
    justify-content: space-between;
  }
</style>
