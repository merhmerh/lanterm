<script lang="ts" module>
  export type SelectOption = { value: string; label: string };
</script>

<script lang="ts" generics="T extends SelectOption">
  // A drop-down list drawn by the page (a native <select> list follows Windows, not the app's theme).
  // A long list (fonts) gets a search field. `row` draws an item, in the list and in the closed field.
  import type { Snippet } from 'svelte';
  import {
    Select,
    SelectContent,
    SelectEmpty,
    SelectInput,
    SelectItem,
    SelectItemIndicator,
    SelectList,
    SelectTrigger,
    SelectValue,
    type ListData,
  } from '@ui-sdk/svelte/select';
  import Icon from './Icon.svelte';

  // Inline type: an interface would be private to the generic component's exported type.
  let {
    label,
    items,
    value,
    onchange,
    id,
    disabled = false,
    row,
  }: {
    /** Accessible name; also the search field's ("Search fonts"). */
    label: string;
    items: T[];
    value: string;
    onchange: (value: string) => void;
    id?: string;
    disabled?: boolean;
    row?: Snippet<[T]>;
  } = $props();

  const SEARCH_FROM = 12;
  const searchable = $derived(items.length > SEARCH_FROM);
  const current = $derived(items.find((i) => i.value === value));

  // The filtered data holds only our own flat items (no groups or separators).
  const shown = (data: ListData<unknown>) => data as T[];
</script>

<Select {items} value={value || null} {disabled} onValueChange={(v) => v !== null && onchange(v)}>
  <SelectTrigger aria-label={label}>
    {#snippet render({ props })}
      <button {...props} {id} class="trigger">
        <SelectValue>
          {#snippet render({ props, state })}
            <span {...props} class="value">
              {#if current && row}{@render row(current)}{:else}{state.label}{/if}
            </span>
          {/snippet}
        </SelectValue>
        <Icon name="down" />
      </button>
    {/snippet}
  </SelectTrigger>
  <SelectContent sideOffset={4} collisionPadding={8}>
    {#snippet render({ props, state, children })}
      <div {...props} class="content">{@render children?.(state)}</div>
    {/snippet}
    {#if searchable}
      <div class="search">
        <Icon name="search" />
        <SelectInput aria-label="Search {label.toLowerCase()}" placeholder="Search">
          {#snippet render({ props })}<input {...props} />{/snippet}
        </SelectInput>
      </div>
      <SelectEmpty>
        {#snippet render({ props })}<p {...props} class="empty">No match</p>{/snippet}
      </SelectEmpty>
    {/if}
    <SelectList>
      {#snippet render({ props, state })}
        <div {...props} class="list">
          {#each shown(state.items) as item (item.value)}
            <SelectItem value={item.value} label={item.label}>
              {#snippet render({ props })}
                <div {...props} class="item">
                  <span class="label">{#if row}{@render row(item)}{:else}{item.label}{/if}</span>
                  <SelectItemIndicator>
                    {#snippet render({ props })}<span {...props} class="check"><Icon name="check" size={14} /></span>{/snippet}
                  </SelectItemIndicator>
                </div>
              {/snippet}
            </SelectItem>
          {/each}
        </div>
      {/snippet}
    </SelectList>
  </SelectContent>
</Select>

<style>
  .trigger {
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    height: var(--control-h);
    margin: 0;
    padding: 0 8px 0 10px;
    font: inherit;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    cursor: pointer;
    outline: none;

    & > :global(svg) {
      flex: none;
      color: var(--muted);
    }
    &:hover:not([data-disabled]) {
      border-color: var(--border-hover);
    }
    &:focus-visible,
    &[data-open] {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent);
    }
    &[data-disabled] {
      opacity: 0.5;
      cursor: default;
    }

    .value {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: left;
    }
  }

  /* The search field stays put; only the list scrolls. */
  .content {
    -webkit-app-region: no-drag;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: max(var(--anchor-width), 200px);
    max-height: min(360px, var(--available-height));
    margin: 0;
    padding: 0;
    color: var(--fg);
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-popup);
    overflow: hidden;
    outline: none;
    transform-origin: var(--transform-origin);

    &[data-starting-style] {
      opacity: 0;
      scale: 0.97;
    }
  }

  .search {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    color: var(--muted);
    border-bottom: 1px solid var(--border-strong);

    &:focus-within {
      color: var(--accent);
    }

    input {
      flex: 1;
      min-width: 0;
      padding: 8px 0;
      font: inherit;
      color: var(--fg);
      background: transparent;
      border: 0;
      outline: none;

      &::placeholder {
        color: var(--muted);
      }
    }
  }

  .empty {
    margin: 0;
    padding: 8px 12px;
    color: var(--muted);

    &:not([data-empty]) {
      display: none;
    }
  }

  .list {
    flex: 1;
    min-height: 0;
    padding: 4px;
    overflow-y: auto;
    outline: none;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0 8px 0 10px;
    border-radius: var(--radius);
    cursor: pointer;
    outline: none;

    .label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .check {
      display: inline-flex;
      color: var(--accent);
    }
    &[data-highlighted] {
      background: var(--accent-bg);
      color: #fff;

      .check {
        color: #fff;
      }
    }
    &[data-selected] {
      font-weight: 600;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .content {
      transition:
        opacity 90ms ease-out,
        scale 90ms ease-out;
    }
  }
</style>
