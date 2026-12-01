// Copy/paste for terminals. The clipboard goes through the main process (Electron's clipboard
// module) — no browser permission prompts or focus requirements.
import type { Terminal } from '@xterm/xterm';

export function copySelection(term: Terminal, clear = true): boolean {
  // Trim the padding xterm keeps at the end of each selected line (like Windows Terminal).
  const text = term
    .getSelection()
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .join('\r\n');
  if (!text.trim()) return false;
  window.lanterm.clipboard.writeText(text);
  if (clear) term.clearSelection();
  return true;
}

/**
 * Pastes the clipboard. Multi-line text into PowerShell at its prompt is handed to PSReadLine's
 * own paste so it lands as one editable command instead of running line by line.
 */
export async function paste(term: Terminal, paneId: string): Promise<void> {
  const text = await window.lanterm.clipboard.readText();
  if (!text) return;
  if (/[\r\n]/.test(text) && (await window.lanterm.pty.pasteMode(paneId)) === 'native') {
    window.lanterm.pty.pasteNative(paneId);
  } else {
    term.paste(text);
  }
  term.focus();
}

/**
 * Ctrl+Shift+C / Ctrl+Shift+V always copy/paste; Ctrl+C copies only when there is a selection
 * (otherwise it reaches the shell as an interrupt); Ctrl+V pastes. Shift+Insert pastes too.
 * Returns false when xterm should NOT process the key.
 */
export function clipboardKeyHandler(term: Terminal, paneId: string) {
  return (e: KeyboardEvent): boolean => {
    if (e.type !== 'keydown') return true;
    if (e.shiftKey && !e.ctrlKey && !e.altKey && e.key === 'Insert') {
      e.preventDefault();
      void paste(term, paneId);
      return false;
    }
    if (!e.ctrlKey || e.altKey || e.metaKey) return true;
    const key = e.key.toLowerCase();
    if (key === 'c' && (e.shiftKey || term.hasSelection())) {
      e.preventDefault();
      copySelection(term);
      return false;
    }
    if (key === 'v') {
      e.preventDefault();
      void paste(term, paneId);
      return false;
    }
    return true;
  };
}
