<script lang="ts">
  import type { PaneNode, Project } from '@shared/types';
  import PaneView from './PaneView.svelte';
  import SplitView from './SplitView.svelte';

  let {
    node,
    project,
    visible,
    top = true,
    right = true,
    left = true,
  }: {
    node: PaneNode;
    project: Project;
    visible: boolean;
    /** This subtree touches the window's top edge (its pane headers form the title bar). */
    top?: boolean;
    /** This subtree touches the right edge (top-right header must clear the window buttons). */
    right?: boolean;
    /** This subtree touches the left edge (top-left header shows the project name when the sidebar is collapsed). */
    left?: boolean;
  } = $props();
  let container = $state<HTMLDivElement>();

  // Whole-pixel pane sizes: proportional flex sizes give panes fractional edges (e.g. y=409.5),
  // which blurs their header icons and text. Cells get rounded px sizes; the last takes the rest.
  let extent = $state(0);
  $effect(() => {
    const el = container;
    if (!el || node.kind !== 'split') return;
    const dir = node.dir;
    const ro = new ResizeObserver(([e]) => {
      if (e) extent = dir === 'row' ? e.contentRect.width : e.contentRect.height;
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
  const pxSizes = $derived.by(() => {
    if (node.kind !== 'split' || extent <= 0) return null;
    const avail = Math.round(extent) - (node.children.length - 1); // minus 1px dividers
    let acc = 0;
    return node.sizes.map((s, i) => {
      if (i === node.sizes.length - 1) return null;
      const end = Math.round(avail * node.sizes.slice(0, i + 1).reduce((a, b) => a + b, 0));
      const px = end - acc;
      acc = end;
      return px;
    });
  });

  // Smallest pane a drag may produce, in px (keeps the pane header's buttons usable).
  const MIN_W = 160;
  const MIN_H = 90;

  function startDrag(e: PointerEvent, i: number) {
    if (node.kind !== 'split' || !container) return;
    const split = node;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const rect = container.getBoundingClientRect();
    const total = split.dir === 'row' ? rect.width : rect.height;
    const start = split.dir === 'row' ? e.clientX : e.clientY;
    const a0 = split.sizes[i]!;
    const b0 = split.sizes[i + 1]!;
    const min = Math.max(0.02, (split.dir === 'row' ? MIN_W : MIN_H) / total);
    document.body.classList.add(split.dir === 'row' ? 'resizing-col' : 'resizing-row');

    const move = (ev: PointerEvent) => {
      const pos = split.dir === 'row' ? ev.clientX : ev.clientY;
      let d = (pos - start) / total;
      const lo = min - a0;
      const hi = b0 - min;
      d = lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, d));
      split.sizes[i] = a0 + d;
      split.sizes[i + 1] = b0 - d;
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-col', 'resizing-row');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }
</script>

{#if node.kind === 'leaf'}
  <PaneView pane={node.pane} {project} {visible} titlebar={top} controls={top && right} first={top && left} />
{:else}
  <div class="split {node.dir}" bind:this={container}>
    {#each node.children as child, i (child.id)}
      {#if i > 0}
        <div
          class="divider {node.dir}"
          role="separator"
          aria-orientation={node.dir === 'row' ? 'vertical' : 'horizontal'}
          onpointerdown={(e) => startDrag(e, i - 1)}
        ></div>
      {/if}
      <div
        class="cell"
        style:flex={pxSizes ? (pxSizes[i] === null ? '1 1 0' : `0 0 ${pxSizes[i]}px`) : `${node.sizes[i] ?? 1} 1 0`}
      >
        <SplitView
          node={child}
          {project}
          {visible}
          top={top && (node.dir === 'row' || i === 0)}
          right={right && (node.dir === 'column' || i === node.children.length - 1)}
          left={left && (node.dir === 'column' || i === 0)}
        />
      </div>
    {/each}
  </div>
{/if}

<style>
  .split {
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
  }
  .split.row {
    flex-direction: row;
  }
  .split.column {
    flex-direction: column;
  }
  .cell {
    flex-basis: 0;
    flex-shrink: 1;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    display: flex;
  }
  .divider {
    flex: none;
    background: var(--border);
    position: relative;
    z-index: 2;
  }
  .divider.row {
    width: 1px;
    cursor: col-resize;
  }
  .divider.column {
    height: 1px;
    cursor: row-resize;
  }
  /* Wider invisible grab area. */
  .divider::after {
    content: '';
    position: absolute;
    inset: -3px;
  }
  .divider:hover,
  .divider:active {
    background: var(--accent);
  }
</style>
