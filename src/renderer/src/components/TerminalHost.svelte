<script lang="ts">
  import { onMount } from 'svelte';
  import * as terminals from '../lib/terminals';

  let { paneId, visible, onfocus }: { paneId: string; visible: boolean; onfocus: () => void } = $props();
  let host: HTMLDivElement;

  onMount(() => {
    terminals.attach(paneId, host, () => onfocus());
    let raf = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => terminals.fitAndSpawn(paneId));
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      terminals.detach(paneId, host);
    };
  });

  $effect(() => {
    terminals.setWebgl(paneId, visible);
    if (visible) requestAnimationFrame(() => terminals.fitAndSpawn(paneId));
  });
</script>

<div class="host" bind:this={host}></div>

<style>
  .host {
    position: absolute;
    inset: 4px 0 0 8px;
    overflow: hidden;
  }
  .host :global(.xterm-host) {
    width: 100%;
    height: 100%;
  }
</style>
