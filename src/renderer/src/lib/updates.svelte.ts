// Update status from main (see src/main/updater.ts), as reactive state for Settings and the sidebar.
import type { UpdateStatus } from '@shared/types';
import { askConfirm, store, ui } from './store.svelte';
import { allPanes } from './tree';

export const updates = $state<{ version: string; status: UpdateStatus }>({ version: '', status: { state: 'unsupported' } });

export function initUpdates(): void {
  void window.lanterm.update.get().then((u) => Object.assign(updates, u));
  window.lanterm.update.onStatus((s) => (updates.status = s));
}

/**
 * Run `action` (which stops every shell), asking first when a command is still running somewhere.
 * Layout is saved either way.
 */
export async function confirmStopShells(title: string, confirmLabel: string, action: () => void): Promise<void> {
  const ids = ui().projects.filter((p) => store.awake[p.id]).flatMap((p) => allPanes(p.root).map((x) => x.id));
  if (ids.length && (await window.lanterm.pty.busy(ids))) {
    askConfirm({
      title,
      message: 'Commands are still running in some terminals. This will stop them. Your layout is saved either way.',
      confirmLabel,
      danger: true,
      onconfirm: action,
    });
  } else action();
}

export function restartToUpdate(): void {
  void confirmStopShells('Restart to update?', 'Restart', () => window.lanterm.update.install());
}
