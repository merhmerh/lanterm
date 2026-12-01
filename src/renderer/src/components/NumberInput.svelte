<script lang="ts">
  // A number field with − and + on either side; arrow keys, Page Up/Down and the wheel (while focused) step it.
  // Every valid change applies at once (settings apply live).
  import {
    NumberInput,
    NumberInputControl,
    NumberInputDecrement,
    NumberInputGroup,
    NumberInputIncrement,
  } from '@ui-sdk/svelte/number-input';
  import Icon from './Icon.svelte';

  interface Props {
    label: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    /** Shown after the number, e.g. "px". */
    unit?: string;
    id?: string;
    onchange: (value: number) => void;
  }

  let { label, value, min, max, step = 1, unit, id, onchange }: Props = $props();
</script>

<NumberInput {value} {min} {max} {step} wheel onValueChange={(v) => v !== null && onchange(v)}>
  <NumberInputGroup>
    {#snippet render({ props })}
      <div {...props} class="number">
        <NumberInputDecrement aria-label="Decrease {label.toLowerCase()}">
          {#snippet render({ props })}<button {...props} class="step"><Icon name="minus" /></button>{/snippet}
        </NumberInputDecrement>
        <span class="field">
          <NumberInputControl aria-label={label}>
            {#snippet render({ props })}<input {...props} {id} class="control" />{/snippet}
          </NumberInputControl>
          {#if unit}<span class="unit" aria-hidden="true">{unit}</span>{/if}
        </span>
        <NumberInputIncrement aria-label="Increase {label.toLowerCase()}">
          {#snippet render({ props })}<button {...props} class="step"><Icon name="plus" /></button>{/snippet}
        </NumberInputIncrement>
      </div>
    {/snippet}
  </NumberInputGroup>
</NumberInput>

<style>
  .number {
    display: inline-flex;
    align-items: stretch;
    box-sizing: border-box;
    height: var(--control-h);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    overflow: hidden;

    &:hover {
      border-color: var(--border-hover);
    }
    &:focus-within {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent);
    }

    .field {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 2px;
      width: 56px;
      border-inline: 1px solid var(--border-strong);
      cursor: text;
    }

    .control {
      width: 3ch;
      min-width: 0;
      margin: 0;
      padding: 0;
      font: inherit;
      font-variant-numeric: tabular-nums;
      text-align: right;
      color: var(--fg);
      background: transparent;
      border: 0;
      outline: none;
    }

    .unit {
      color: var(--muted);
    }

    .step {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      margin: 0;
      padding: 0;
      color: var(--muted);
      background: transparent;
      border: 0;
      cursor: pointer;

      &:hover:not([data-disabled]) {
        color: var(--fg);
        background: var(--hover-bg);
      }
      &:active:not([data-disabled]) {
        background: var(--selected-bg);
      }
      &:focus-visible {
        outline: 1px solid var(--accent);
        outline-offset: -2px;
      }
      &[data-disabled] {
        opacity: 0.35;
        cursor: default;
      }
    }
  }
</style>
