<script lang="ts">
  type Name = 'splitRight' | 'splitDown' | 'close' | 'more' | 'plus' | 'gear' | 'search' | 'up' | 'down' | 'restart' | 'sleep' | 'terminal' | 'sidebar';
  let { name, size = 16 }: { name: Name; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if name === 'splitRight'}
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><line x1="8" y1="2.5" x2="8" y2="13.5" />
  {:else if name === 'splitDown'}
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><line x1="1.5" y1="8" x2="14.5" y2="8" />
  {:else if name === 'close'}
    <path d="M4 4l8 8M12 4l-8 8" />
  {:else if name === 'more'}
    <circle cx="3.5" cy="8" r=".6" fill="currentColor" /><circle cx="8" cy="8" r=".6" fill="currentColor" /><circle cx="12.5" cy="8" r=".6" fill="currentColor" />
  {:else if name === 'plus'}
    <path d="M8 3v10M3 8h10" />
  {:else if name === 'gear'}
    <path
      d="M6.9 1.5h2.2l.35 1.75a5 5 0 0 1 1.25.72l1.7-.57 1.1 1.9-1.35 1.18a5 5 0 0 1 0 1.44l1.35 1.18-1.1 1.9-1.7-.57a5 5 0 0 1-1.25.72L9.1 14.5H6.9l-.35-1.75a5 5 0 0 1-1.25-.72l-1.7.57-1.1-1.9 1.35-1.18a5 5 0 0 1 0-1.44L2.5 6.9l1.1-1.9 1.7.57a5 5 0 0 1 1.25-.72z"
    /><circle cx="8" cy="8" r="2" />
  {:else if name === 'search'}
    <circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" />
  {:else if name === 'up'}
    <path d="M4 10l4-4 4 4" />
  {:else if name === 'down'}
    <path d="M4 6l4 4 4-4" />
  {:else if name === 'restart'}
    <path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M13 2.5v3h-3" />
  {:else if name === 'terminal'}
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M4.5 6l2 2-2 2M8 10.5h3.5" />
  {:else if name === 'sidebar'}
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><line x1="6" y1="2.5" x2="6" y2="13.5" />
  {:else if name === 'sleep'}
    <path d="M12.5 10.2A5.5 5.5 0 0 1 5.8 3.5a5.5 5.5 0 1 0 6.7 6.7z" />
  {/if}
</svg>
