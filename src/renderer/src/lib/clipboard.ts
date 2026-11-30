import type { Terminal } from '@xterm/xterm';

export async function copySelection(term: Terminal): Promise<boolean> {
  const text = term.getSelection();
  if (!text) return false;
  await navigator.clipboard.writeText(text);
  term.clearSelection();
  return true;
}

export async function paste(term: Terminal): Promise<void> {
  const text = await navigator.clipboard.readText();
  if (text) term.paste(text);
}

/**
 * Ctrl+Shift+C / Ctrl+Shift+V always copy/paste; Ctrl+C copies only when there is a selection
 * (otherwise it reaches the shell as SIGINT); Ctrl+V pastes.
 * Returns false when xterm should NOT process the key.
 */
export function clipboardKeyHandler(term: Terminal) {
  return (e: KeyboardEvent): boolean => {
    if (e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true;
    const key = e.key.toLowerCase();
    if (key === 'c' && (e.shiftKey || term.hasSelection())) {
      e.preventDefault();
      void copySelection(term);
      return false;
    }
    if (key === 'v') {
      e.preventDefault();
      void paste(term);
      return false;
    }
    return true;
  };
}
