<script lang="ts">
  // An on/off switch for a setting.
  import { Switch, SwitchThumb } from '@ui-sdk/svelte/switch';

  interface Props {
    label: string;
    checked: boolean;
    id?: string;
    onchange: (checked: boolean) => void;
  }

  let { label, checked, id, onchange }: Props = $props();
</script>

<Switch {checked} onCheckedChange={onchange}>
  {#snippet render({ props, state, children })}
    <button {...props} {id} class="track" aria-label={label}>{@render children?.(state)}</button>
  {/snippet}
  <SwitchThumb>
    {#snippet render({ props })}<span {...props} class="thumb"></span>{/snippet}
  </SwitchThumb>
</Switch>

<style>
  .track {
    position: relative;
    flex: none;
    box-sizing: border-box;
    width: 36px;
    height: 20px;
    margin: 0;
    padding: 0;
    border-radius: 10px;
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    cursor: pointer;

    &:hover {
      border-color: var(--border-hover);
    }
    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    &[data-checked] {
      background: var(--accent);
      border-color: var(--accent);
    }

    .thumb {
      position: absolute;
      top: 3px;
      left: 3px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--muted);

      &[data-checked] {
        background: #fff;
        transform: translateX(16px);
      }
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .track,
    .track .thumb {
      transition:
        background-color 120ms,
        border-color 120ms,
        transform 120ms;
    }
  }
</style>
