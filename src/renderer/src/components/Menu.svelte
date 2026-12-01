<script lang="ts" module>
  export interface MenuSwatch {
    name: string;
    /** undefined = "no color". */
    value: string | undefined;
    selected?: boolean;
    action: () => void;
  }

  export interface MenuItem {
    label?: string;
    header?: string;
    separator?: boolean;
    danger?: boolean;
    disabled?: boolean;
    /** Shown dimmed on the right, e.g. a hint. */
    hint?: string;
    /** A row of color swatches instead of a text item. */
    swatches?: MenuSwatch[];
    action?: () => void;
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte';

  let {
    items,
    x,
    y,
    anchor,
    onclose,
  }: {
    items: MenuItem[];
    x: number;
    y: number;
    /** Rect of the button that opened the menu; the menu flips above it when there's no room below. */
    anchor?: DOMRect;
    onclose: () => void;
  } = $props();
  let el: HTMLDivElement;
  let pos = $state({ left: -9999, top: -9999 });

  function titlebarH(): number {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-h')) || 0;
  }

  function focusables(): HTMLElement[] {
    return [...el.querySelectorAll<HTMLElement>('[data-menu-focus]:not(:disabled)')];
  }

  function moveFocus(delta: number) {
    const list = focusables();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = i < 0 ? (delta > 0 ? 0 : list.length - 1) : (i + delta + list.length) % list.length;
    list[next]!.focus();
  }

  onMount(() => {
    // Keep the menu inside the window; open upward from the anchor if it doesn't fit below.
    const r = el.getBoundingClientRect();
    let top = y;
    if (top + r.height > window.innerHeight - 4 && anchor) top = anchor.top - r.height - 2;
    pos = {
      left: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)),
      // Never under the top row (title bar / window buttons).
      top: Math.max(titlebarH() + 4, Math.min(top, window.innerHeight - r.height - 4)),
    };
    const restore = document.activeElement as HTMLElement | null;
    focusables()[0]?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => {
      if (!el.contains(e.target as Node)) onclose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onclose();
        restore?.focus?.();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        moveFocus(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        moveFocus(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onclose);
    window.addEventListener('resize', onclose);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onclose);
      window.removeEventListener('resize', onclose);
    };
  });

  function run(action: (() => void) | undefined) {
    onclose();
    action?.();
  }
</script>

<div class="menu" role="menu" bind:this={el} style:left="{pos.left}px" style:top="{pos.top}px">
  {#each items as item, i (i)}
    {#if item.separator}
      <div class="sep" role="separator"></div>
    {:else if item.header}
      <div class="header">{item.header}</div>
    {:else if item.swatches}
      <div class="swatches" role="group" aria-label={item.label ?? 'Color'}>
        {#each item.swatches as s (s.name)}
          <button
            class="swatch"
            class:none={!s.value}
            class:selected={s.selected}
            role="menuitemradio"
            aria-checked={!!s.selected}
            aria-label={s.name}
            title={s.name}
            data-menu-focus
            style:--c={s.value ?? 'transparent'}
            onclick={() => run(s.action)}
          ></button>
        {/each}
      </div>
    {:else}
      <button
        class="item"
        role="menuitem"
        class:danger={item.danger}
        disabled={item.disabled}
        data-menu-focus
        onclick={() => run(item.action)}
        ><span>{item.label}</span>{#if item.hint}<span class="hint">{item.hint}</span>{/if}</button
      >
    {/if}
  {/each}
</div>

<style>
  .menu {
    position: fixed;
    -webkit-app-region: no-drag;
    z-index: 100;
    min-width: 190px;
    max-height: calc(100vh - var(--titlebar-h) - 8px);
    overflow-y: auto;
    padding: 4px;
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
  }
  .item {
    all: unset;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 6px 10px;
    border-radius: 4px;
    cursor: pointer;
    white-space: nowrap;
  }
  .item:hover:not(:disabled),
  .item:focus-visible {
    background: var(--accent-bg);
    color: #fff;
  }
  .item:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .hint {
    margin-left: auto;
    color: var(--muted);
    font-size: 12px;
  }
  .danger {
    color: var(--danger);
  }
  .danger:hover:not(:disabled),
  .danger:focus-visible {
    background: color-mix(in srgb, var(--danger) 22%, transparent);
    color: #ffb4b4;
  }
  .header {
    padding: 6px 10px 3px;
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .sep {
    height: 1px;
    margin: 4px 2px;
    background: var(--border-strong);
    opacity: 0.6;
  }
  .swatches {
    display: flex;
    gap: 6px;
    padding: 4px 10px 6px;
  }
  .swatch {
    all: unset;
    box-sizing: border-box;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--c);
    cursor: pointer;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12) inset;
  }
  .swatch.none {
    border: 1px solid var(--muted);
    background: linear-gradient(135deg, transparent 45%, var(--muted) 45%, var(--muted) 55%, transparent 55%);
  }
  .swatch:hover,
  .swatch:focus-visible {
    outline: 2px solid var(--fg);
    outline-offset: 1px;
  }
  .swatch.selected {
    outline: 2px solid #fff;
    outline-offset: 2px;
  }
</style>
