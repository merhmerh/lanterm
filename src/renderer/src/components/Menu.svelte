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

  /** Where a menu opens: beside an element (a "…" button) or at a point (a right-click). */
  export type MenuAnchor = Element | { x: number; y: number };
</script>

<script lang="ts">
  // A popup menu built on ui-sdk's Menu: keyboard, typeahead, focus return and dismissal come from it.
  // Mounted open; it reports closing through onclose and the owner unmounts it.
  import { onMount } from 'svelte';
  import {
    createMenuController,
    Menu,
    MenuContent,
    MenuGroup,
    MenuGroupLabel,
    MenuItem as Item,
    MenuRadioGroup,
    MenuRadioItem,
    MenuSeparator,
  } from '@ui-sdk/svelte/menu';

  interface Props {
    items: MenuItem[];
    anchor: MenuAnchor;
    side?: 'top' | 'bottom' | 'left' | 'right';
    align?: 'start' | 'center' | 'end';
    /** Opened from the keyboard: focus the first item. A pointer open focuses the menu itself. */
    keyboard?: boolean;
    onclose: () => void;
  }

  let { items, anchor, side = 'bottom', align = 'start', keyboard = false, onclose }: Props = $props();

  const menu = createMenuController();

  // A run of items before a header belongs to no group; a header starts a group up to the next separator.
  // Items run through the menu's onAction by their index in `items`.
  type Entry = { item: MenuItem; value: string };
  type Block = { header?: string; items: Entry[] } | { separator: true };
  const blocks = $derived.by(() => {
    const out: Block[] = [];
    let cur: { header?: string; items: Entry[] } | null = null;
    for (const [i, item] of items.entries()) {
      if (item.separator) {
        out.push({ separator: true });
        cur = null;
      } else if (item.header) {
        cur = { header: item.header, items: [] };
        out.push(cur);
      } else {
        if (!cur) {
          cur = { items: [] };
          out.push(cur);
        }
        cur.items.push({ item, value: String(i) });
      }
    }
    return out;
  });

  let content = $state<HTMLElement>();

  onMount(() => {
    // Replaced by another menu (unmount): that one owns the state now.
    void menu.open({ anchor, focus: keyboard ? 'first' : 'popup' }).then((r) => r.reason !== 'unmount' && onclose());
  });

  // Opened from code, not from a trigger: put focus in it ourselves so arrow keys and typeahead work.
  function focusIn() {
    if (!content || content.contains(document.activeElement)) return;
    const first = keyboard ? content.querySelector<HTMLElement>('[data-slot="menu-item"]:not([data-disabled])') : null;
    (first ?? content).focus({ preventScroll: true });
  }
</script>

<Menu controller={menu} onAction={(value) => items[Number(value)]?.action?.()} onOpenChangeComplete={(open) => open && focusIn()}>
  <MenuContent {side} {align} sideOffset={4} collisionPadding={6}>
    {#snippet render({ props, children, state })}
      <div {...props} class="menu" bind:this={content}>{@render children?.(state)}</div>
    {/snippet}
    {#each blocks as block, b (b)}
      {#if 'separator' in block}
        <MenuSeparator>
          {#snippet render({ props })}<div {...props} class="sep"></div>{/snippet}
        </MenuSeparator>
      {:else}
        <MenuGroup>
          {#if block.header}
            <MenuGroupLabel>
              {#snippet render({ props })}<div {...props} class="header">{block.header}</div>{/snippet}
            </MenuGroupLabel>
          {/if}
          {#each block.items as { item, value } (value)}
            {#if item.swatches}
              {const selected = item.swatches.find((s) => s.selected)?.name ?? null}
              <MenuRadioGroup
                value={selected}
                name={value}
                onValueChange={(name) => item.swatches?.find((s) => s.name === name)?.action()}
              >
                {#snippet render({ props })}
                  <div {...props} class="swatches" aria-label={item.label ?? 'Color'}>
                    {#each item.swatches ?? [] as s (s.name)}
                      <MenuRadioItem value={s.name} label={s.name} closeOnSelect>
                        {#snippet render({ props })}
                          <span
                            {...props}
                            class="swatch"
                            class:none={!s.value}
                            aria-label={s.name}
                            style:--c={s.value ?? 'transparent'}
                          ></span>
                        {/snippet}
                      </MenuRadioItem>
                    {/each}
                  </div>
                {/snippet}
              </MenuRadioGroup>
            {:else}
              <Item {value} label={item.label} disabled={item.disabled} destructive={item.danger}>
                {#snippet render({ props })}
                  <div {...props} class="item">
                    <span class="label">{item.label}</span>
                    {#if item.hint}<span class="hint">{item.hint}</span>{/if}
                  </div>
                {/snippet}
              </Item>
            {/if}
          {/each}
        </MenuGroup>
      {/if}
    {/each}
  </MenuContent>
</Menu>

<style>
  .menu {
    -webkit-app-region: no-drag;
    min-width: 200px;
    max-height: min(560px, var(--available-height));
    overflow-y: auto;
    box-sizing: border-box;
    margin: 0;
    padding: 4px;
    color: var(--fg);
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-popup);
    outline: none;
    transform-origin: var(--transform-origin);

    &[data-starting-style] {
      opacity: 0;
      scale: 0.97;
    }

    .item {
      display: flex;
      align-items: center;
      gap: 16px;
      height: 28px;
      padding: 0 10px;
      border-radius: var(--radius);
      white-space: nowrap;
      cursor: default;
      outline: none;

      &[data-highlighted] {
        background: var(--accent-bg);
        color: #fff;
      }
      &[data-disabled] {
        color: color-mix(in srgb, var(--fg) 40%, transparent);
        background: transparent;
      }
      &[data-disabled][data-highlighted] {
        background: var(--hover-bg);
      }
      &[data-destructive] {
        color: var(--danger);

        &[data-highlighted] {
          background: color-mix(in srgb, var(--danger) 22%, transparent);
          color: #ffb4b4;
        }
      }

      .hint {
        margin-left: auto;
        color: var(--muted);
        font-size: 12px;
      }
      &[data-highlighted] .hint {
        color: color-mix(in srgb, #fff 70%, transparent);
      }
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
      gap: 8px;
      padding: 4px 10px 6px;
    }

    .swatch {
      box-sizing: border-box;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--c);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12) inset;
      outline: none;

      &.none {
        border: 1px solid var(--muted);
        background: linear-gradient(135deg, transparent 45%, var(--muted) 45%, var(--muted) 55%, transparent 55%);
      }
      &[data-highlighted] {
        outline: 2px solid var(--fg);
        outline-offset: 1px;
      }
      &[data-checked] {
        outline: 2px solid #fff;
        outline-offset: 2px;
      }
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .menu {
      transition:
        opacity 90ms ease-out,
        scale 90ms ease-out;
    }
  }
</style>
