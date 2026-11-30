<script lang="ts">
  import { sameShell, shellLabel } from '@shared/types';
  import { store, ui } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  const FONTS = ["'Cascadia Mono', Consolas, 'Courier New', monospace", "'Cascadia Code'", 'Consolas', "'JetBrains Mono'", "'Fira Code'", "'Courier New'", "'Lucida Console'"];

  const s = $derived(ui().settings);
  let fontInput = $state(ui().settings.fontFamily);

  function close() {
    store.settingsOpen = false;
  }

  function setSize(n: number) {
    s.fontSize = Math.max(8, Math.min(32, Math.round(n)));
  }

  const defaultShellIndex = $derived(store.shells.findIndex((o) => sameShell(o.shell, s.defaultShell)));
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} />

<div class="backdrop" role="presentation" onmousedown={(e) => e.target === e.currentTarget && close()}>
  <div class="dialog" role="dialog" aria-label="Settings">
    <div class="head">
      <h2>Settings</h2>
      <button class="icon" title="Close" onclick={close}><Icon name="close" /></button>
    </div>

    <label class="field">
      <span>Font</span>
      <input
        list="myterm-fonts"
        bind:value={fontInput}
        onchange={() => {
          if (fontInput.trim()) s.fontFamily = fontInput.trim();
        }}
      />
      <datalist id="myterm-fonts">
        {#each FONTS as f (f)}<option value={f}></option>{/each}
      </datalist>
    </label>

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
      <button class="text danger" onclick={() => window.myterm.app.quit()}>Quit myterm</button>
      <button class="primary" onclick={close}>Done</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgba(0, 0, 0, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .dialog {
    width: 420px;
    max-width: calc(100vw - 32px);
    padding: 16px 18px;
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .head {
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
    display: flex;
    justify-content: space-between;
  }
</style>
