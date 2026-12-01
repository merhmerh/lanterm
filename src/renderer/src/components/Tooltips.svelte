<script lang="ts">
  // The app's one tooltip; elements show it with `{@attach tip(text)}` (lib/tooltip.ts).
  import { Tooltip, TooltipContent, type TooltipContentState } from '@ui-sdk/svelte/tooltip';
  import { tooltip } from '../lib/tooltip';
</script>

<Tooltip controller={tooltip}>
  <TooltipContent sideOffset={6} collisionPadding={6}>
    {#snippet render({ props, state }: { props: Record<string, unknown>; state: TooltipContentState<string> })}
      <div {...props} class="tip">{state.payload ?? ''}</div>
    {/snippet}
  </TooltipContent>
</Tooltip>

<style>
  .tip {
    max-width: 320px;
    margin: 0;
    padding: 4px 8px;
    font-size: 12px;
    line-height: 1.4;
    color: var(--fg);
    background: var(--tooltip-bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4);
    pointer-events: none;
    transform-origin: var(--transform-origin);

    &[data-starting-style] {
      opacity: 0;
      scale: 0.96;
    }
    &[data-instant] {
      transition: none;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .tip {
      transition:
        opacity 100ms ease-out,
        scale 100ms ease-out;
    }
  }
</style>
