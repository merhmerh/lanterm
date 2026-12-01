<script lang="ts">
  import { onMount } from 'svelte';
  import * as terminals from '../lib/terminals';
  import Icon from './Icon.svelte';
  import { tip } from '../lib/tooltip';

  let { paneId, onclose }: { paneId: string; onclose: () => void } = $props();
  let query = $state('');
  let input: HTMLInputElement;
  let found = $state(true);

  const opts = { decorations: { matchOverviewRuler: '#d18616', activeMatchColorOverviewRuler: '#d18616', matchBackground: '#623315', activeMatchBackground: '#a0522d' } };

  function find(backwards = false) {
    const s = terminals.get(paneId)?.search;
    if (!s || !query) return;
    found = backwards ? s.findPrevious(query, opts) : s.findNext(query, opts);
  }

  function close() {
    terminals.get(paneId)?.search.clearDecorations();
    onclose();
    terminals.focus(paneId);
  }

  onMount(() => input.focus());
</script>

<div class="search">
  <input
    bind:this={input}
    bind:value={query}
    class:notfound={!found && query}
    placeholder="Find"
    oninput={() => find()}
    onkeydown={(e) => {
      if (e.key === 'Enter') find(e.shiftKey);
      else if (e.key === 'Escape') close();
    }}
  />
  <button class="icon" {@attach tip('Previous match (Shift+Enter)')} onclick={() => find(true)}><Icon name="up" /></button>
  <button class="icon" {@attach tip('Next match (Enter)')} onclick={() => find()}><Icon name="down" /></button>
  <button class="icon" {@attach tip('Close search')} onclick={close}><Icon name="close" /></button>
</div>

<style>
  .search {
    position: absolute;
    top: 6px;
    right: 14px;
    z-index: 10;
    display: flex;
    gap: 2px;
    align-items: center;
    /* Fixed whole-pixel heights so the buttons' icons don't land on half pixels. */
    box-sizing: border-box;
    height: 34px;
    padding: 0 4px;
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4);
  }
  input {
    box-sizing: border-box;
    height: 24px;
    width: 200px;
    padding: 4px 6px;
    background: var(--input-bg);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: 4px;
    outline: none;
    font: inherit;
  }
  input:focus {
    border-color: var(--accent);
  }
  input.notfound {
    border-color: var(--danger);
  }
</style>
