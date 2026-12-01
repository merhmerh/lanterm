<script lang="ts">
  // A yes/no question over the app, built on ui-sdk's AlertDialog (modal, focus trap, Escape = cancel).
  import {
    AlertDialog,
    AlertDialogBackdrop,
    AlertDialogClose,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
  } from '@ui-sdk/svelte/alert-dialog';

  interface Props {
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onconfirm: () => void;
    /** After it has closed (either answer), once its exit animation is done: the owner unmounts it. */
    onclose: () => void;
  }

  let { title, message, confirmLabel, danger = false, onconfirm, onclose }: Props = $props();
  let open = $state(true);
</script>

<AlertDialog
  {open}
  onOpenChange={(next, details) => {
    if (next) return;
    open = false;
    if (details.returnValue === 'confirm') onconfirm();
  }}
  onOpenChangeComplete={(next) => !next && onclose()}
>
  <AlertDialogBackdrop>
    {#snippet render({ props })}<div {...props} class="backdrop"></div>{/snippet}
  </AlertDialogBackdrop>
  <!-- Destructive actions start on Cancel so a stray Enter can't delete anything. -->
  <AlertDialogContent initialFocus={danger ? '.cancel' : '.confirm'}>
    {#snippet render({ props, state, children })}
      <div {...props} class="dialog">{@render children?.(state)}</div>
    {/snippet}
    <AlertDialogTitle>
      {#snippet render({ props })}<h2 {...props}>{title}</h2>{/snippet}
    </AlertDialogTitle>
    <AlertDialogDescription>
      {#snippet render({ props })}<p {...props}>{message}</p>{/snippet}
    </AlertDialogDescription>
    <div class="actions">
      <AlertDialogClose>
        {#snippet render({ props })}<button {...props} class="text cancel">Cancel</button>{/snippet}
      </AlertDialogClose>
      <AlertDialogClose value="confirm">
        {#snippet render({ props })}
          <button {...props} class="confirm {danger ? 'danger-solid' : 'primary'}">{confirmLabel}</button>
        {/snippet}
      </AlertDialogClose>
    </div>
  </AlertDialogContent>
</AlertDialog>

<style>
  .backdrop {
    position: fixed;
    /* Below the top row: it stays a working title bar (drag, window buttons) while a dialog is open. */
    inset: var(--titlebar-h) 0 0 0;
    background: rgba(0, 0, 0, 0.5);

    &[data-starting-style] {
      opacity: 0;
    }
  }

  .dialog {
    -webkit-app-region: no-drag;
    position: fixed;
    inset: 0;
    width: 380px;
    max-width: calc(100vw - 32px);
    height: fit-content;
    max-height: calc(100vh - var(--titlebar-h) - 24px);
    margin: auto;
    overflow-y: auto;
    box-sizing: border-box;
    padding: 18px 20px 16px;
    color: var(--fg);
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
    outline: none;

    &[data-starting-style] {
      opacity: 0;
      scale: 0.97;
    }

    h2 {
      margin: 0 0 8px;
      font-size: 15px;
      font-weight: 600;
      color: #fff;
    }
    p {
      margin: 0 0 18px;
      line-height: 1.5;
    }
    .actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .backdrop {
      transition: opacity 120ms ease-out;
    }
    .dialog {
      transition:
        opacity 140ms ease-out,
        scale 140ms ease-out;
    }
  }
</style>
