<script lang="ts">
  import { onMount } from 'svelte';
  import { Terminal } from '@xterm/xterm';
  import { FitAddon } from '@xterm/addon-fit';
  import { WebglAddon } from '@xterm/addon-webgl';
  import { WebLinksAddon } from '@xterm/addon-web-links';
  import { SearchAddon } from '@xterm/addon-search';
  import type { ShellKind } from '@shared/types';
  import { subscribe } from './lib/ptyBus';
  import { clipboardKeyHandler, copySelection, paste } from './lib/clipboard';

  interface Props {
    paneId: string;
    shell: ShellKind;
    cwd: string;
  }

  let { paneId, shell, cwd }: Props = $props();
  let host: HTMLDivElement;
  let exited = $state<number | null>(null);

  onMount(() => {
    const term = new Terminal({
      fontFamily: "'Cascadia Mono', Consolas, 'Courier New', monospace",
      fontSize: 14,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 10000,
      theme: { background: '#1e1e1e' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri)));
    term.loadAddon(new SearchAddon());
    term.attachCustomKeyEventHandler(clipboardKeyHandler(term));
    term.open(host);

    let webgl: WebglAddon | null = null;
    try {
      webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl?.dispose();
        webgl = null;
      });
      term.loadAddon(webgl);
    } catch {
      webgl = null; // Falls back to the DOM renderer.
    }

    fit.fit();

    const unsubscribe = subscribe(
      paneId,
      (chunk) => term.write(chunk),
      (code) => {
        exited = code;
      },
    );
    const input = term.onData((data) => window.myterm.pty.write(paneId, data));
    const resized = term.onResize(({ cols, rows }) => window.myterm.pty.resize(paneId, cols, rows));

    // Right-click: copy if there is a selection, otherwise paste.
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      void copySelection(term).then((copied) => (copied ? undefined : paste(term)));
    };
    host.addEventListener('contextmenu', onContextMenu);

    let raf = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => fit.fit());
    });
    observer.observe(host);

    void window.myterm.pty.spawn(paneId, { shell, cwd, cols: term.cols, rows: term.rows });
    term.focus();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      host.removeEventListener('contextmenu', onContextMenu);
      input.dispose();
      resized.dispose();
      unsubscribe();
      window.myterm.pty.kill(paneId);
      term.dispose();
    };
  });
</script>

<div class="pane">
  <div class="term" bind:this={host}></div>
  {#if exited !== null}
    <div class="exited">Process exited with code {exited}</div>
  {/if}
</div>

<style>
  .pane {
    position: relative;
    height: 100%;
    width: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .term {
    flex: 1;
    min-height: 0;
    padding: 4px 0 0 6px;
  }
  .exited {
    padding: 4px 8px;
    border-top: 1px solid var(--border);
    color: #e0a050;
  }
</style>
