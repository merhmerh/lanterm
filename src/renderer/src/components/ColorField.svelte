<script lang="ts">
  // A color setting: a swatch button that opens a picker (area, hue, hex field, presets). Changes apply live.
  import {
    ColorPicker,
    ColorPickerArea,
    ColorPickerAreaThumb,
    ColorPickerInput,
    ColorPickerSlider,
    ColorPickerSliderThumb,
    ColorPickerSwatchItem,
    ColorPickerSwatches,
  } from '@ui-sdk/svelte/color-picker';
  import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/svelte/popover';

  interface Props {
    label: string;
    /** #rrggbb */
    value: string;
    id?: string;
    presets?: string[];
    onchange: (value: string) => void;
  }

  let { label, value, id, presets = [], onchange }: Props = $props();
</script>

<ColorPicker aria-label={label} space="hsv" format="hex" {value} onValueChange={(v) => onchange(v.toLowerCase())}>
  <Popover>
    <PopoverTrigger aria-label="{label}: {value}">
      {#snippet render({ props })}
        <button {...props} {id} class="trigger">
          <span class="chip" style:background={value}></span>
          <span class="hex">{value}</span>
        </button>
      {/snippet}
    </PopoverTrigger>
    <PopoverContent side="bottom" align="end" sideOffset={4} collisionPadding={8} aria-label={label}>
      {#snippet render({ props, state, children })}
        <div {...props} class="panel">{@render children?.(state)}</div>
      {/snippet}
      <ColorPickerArea>
        {#snippet render({ props, state, children })}<div {...props} class="area">{@render children?.(state)}</div>{/snippet}
        <ColorPickerAreaThumb>
          {#snippet render({ props })}<span {...props} class="thumb"></span>{/snippet}
        </ColorPickerAreaThumb>
      </ColorPickerArea>
      <ColorPickerSlider channel="hue">
        {#snippet render({ props, state, children })}<div {...props} class="slider">{@render children?.(state)}</div>{/snippet}
        <ColorPickerSliderThumb>
          {#snippet render({ props })}<span {...props} class="thumb"></span>{/snippet}
        </ColorPickerSliderThumb>
      </ColorPickerSlider>
      <ColorPickerInput aria-label="Hex">
        {#snippet render({ props })}<input {...props} class="hex-input" spellcheck="false" />{/snippet}
      </ColorPickerInput>
      {#if presets.length}
        <ColorPickerSwatches aria-label="Presets">
          {#snippet render({ props, state, children })}<div {...props} class="presets">{@render children?.(state)}</div>{/snippet}
          {#each presets as p (p)}
            <ColorPickerSwatchItem value={p}>
              {#snippet render({ props })}<span {...props} class="preset"></span>{/snippet}
            </ColorPickerSwatchItem>
          {/each}
        </ColorPickerSwatches>
      {/if}
    </PopoverContent>
  </Popover>
</ColorPicker>

<style>
  .trigger {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    height: var(--control-h);
    margin: 0;
    padding: 0 10px 0 6px;
    font: inherit;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    cursor: pointer;
    outline: none;

    &:hover {
      border-color: var(--border-hover);
    }
    &:focus-visible,
    &[data-open] {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent);
    }
  }
  .chip {
    width: 18px;
    height: 18px;
    border-radius: 3px;
    box-shadow: 0 0 0 1px rgba(128, 128, 128, 0.45) inset;
  }
  .hex {
    min-width: 7ch;
    font-family: 'Cascadia Mono', Consolas, monospace;
    font-size: 12px;
    text-transform: uppercase;
  }

  .panel {
    -webkit-app-region: no-drag;
    box-sizing: border-box;
    width: 232px;
    margin: 0;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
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
  }
  .area {
    position: relative;
    height: 140px;
    border-radius: var(--radius);
    background: var(--color-area-background);
    touch-action: none;
  }
  .slider {
    position: relative;
    height: 12px;
    border-radius: 6px;
    background: var(--color-slider-background);
    touch-action: none;
  }
  .thumb {
    box-sizing: border-box;
    width: 14px;
    height: 14px;
    translate: -50% -50%;
    border-radius: 50%;
    border: 2px solid #fff;
    background: var(--color-picker-color);
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5);
    outline: none;

    &:focus-visible {
      box-shadow:
        0 0 0 1px rgba(0, 0, 0, 0.5),
        0 0 0 3px var(--accent);
    }
  }
  .slider .thumb {
    top: 50%;
  }
  .hex-input {
    box-sizing: border-box;
    height: 28px;
    padding: 0 8px;
    font-family: 'Cascadia Mono', Consolas, monospace;
    font-size: 12px;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    outline: none;

    &:focus {
      border-color: var(--accent);
    }
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .preset {
    box-sizing: border-box;
    width: 20px;
    height: 20px;
    border-radius: 4px;
    background: var(--color-picker-color);
    box-shadow: 0 0 0 1px rgba(128, 128, 128, 0.35) inset;
    cursor: pointer;
    outline: none;

    &[data-selected] {
      outline: 2px solid var(--fg);
      outline-offset: 1px;
    }
    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .panel {
      transition:
        opacity 90ms ease-out,
        scale 90ms ease-out;
    }
  }
</style>
