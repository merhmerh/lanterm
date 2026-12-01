<script lang="ts">
  import { onMount } from 'svelte';

  let {
    title,
    message,
    confirmLabel,
    danger = false,
    onconfirm,
    oncancel,
  }: {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  let confirmBtn: HTMLButtonElement;
  let cancelBtn: HTMLButtonElement;
  let dialog: HTMLDivElement;

  onMount(() => {
    const restore = document.activeElement as HTMLElement | null;
    // Destructive actions start on Cancel so a stray Enter can't delete anything.
    const first = () => (danger ? cancelBtn : confirmBtn)?.focus();
    first();
    requestAnimationFrame(() => {
      if (!dialog?.contains(document.activeElement)) first();
    });
    return () => restore?.focus?.();
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      oncancel();
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const list = [...dialog.querySelectorAll<HTMLElement>('button')];
      const i = list.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="backdrop" role="presentation" onmousedown={(e) => e.target === e.currentTarget && oncancel()}>
  <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-msg" bind:this={dialog}>
    <h2 id="confirm-title">{title}</h2>
    <p id="confirm-msg">{message}</p>
    <div class="actions">
      <button class="text" bind:this={cancelBtn} onclick={oncancel}>Cancel</button>
      <button bind:this={confirmBtn} class={danger ? 'danger-solid' : 'primary'} onclick={onconfirm}>{confirmLabel}</button>
    </div>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    /* Below the top row: it stays a working title bar (drag, window buttons) while a dialog is open. */
    inset: var(--titlebar-h) 0 0 0;
    -webkit-app-region: no-drag;
    z-index: 60;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    animation: fade 0.12s ease-out;
  }
  .dialog {
    width: 380px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - var(--titlebar-h) - 24px);
    overflow-y: auto;
    box-sizing: border-box;
    padding: 18px 20px 16px;
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
    animation: pop 0.14s ease-out;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 15px;
    font-weight: 600;
    color: #fff;
  }
  p {
    margin: 0 0 18px;
    color: var(--fg);
    line-height: 1.5;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.97);
    }
  }
</style>
