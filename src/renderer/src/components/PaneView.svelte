<script lang="ts">
  import { shellLabel, type Pane, type Project, type ShellKind } from '@shared/types';
  import { displayCwd } from '@shared/cwd';
  import { requestClosePane, restartPane, setActivePane, split, store } from '../lib/store.svelte';
  import * as terminals from '../lib/terminals';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import SearchBar from './SearchBar.svelte';
  import TerminalHost from './TerminalHost.svelte';

  let { pane, project, visible }: { pane: Pane; project: Project; visible: boolean } = $props();
  let menu = $state<{ x: number; y: number; anchor?: DOMRect; items: MenuItem[] } | null>(null);

  // Smallest pane a split may create (matches the drag minimum in SplitView).
  const MIN_W = 160;
  const MIN_H = 90;
  let paneEl = $state<HTMLDivElement>();
  let size = $state({ w: 0, h: 0 });
  $effect(() => {
    if (!paneEl) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) size = { w: e.contentRect.width, h: e.contentRect.height };
    });
    ro.observe(paneEl);
    return () => ro.disconnect();
  });
  // Unknown size (hidden project) counts as roomy.
  const canRight = $derived(size.w === 0 || (size.w - 1) / 2 >= MIN_W);
  const canDown = $derived(size.h === 0 || (size.h - 1) / 2 >= MIN_H);

  const active = $derived(project.activePaneId === pane.id);
  const exitCode = $derived(store.exited[pane.id]);
  const onlyPane = $derived(project.root?.kind === 'leaf');

  function activate() {
    setActivePane(project, pane.id);
  }

  function shellItems(dir: 'row' | 'column'): MenuItem[] {
    const ok = dir === 'row' ? canRight : canDown;
    return store.shells.map((s) => ({ label: s.label, disabled: !ok, action: () => doSplit(dir, s.shell) }));
  }

  function doSplit(dir: 'row' | 'column', shell?: ShellKind) {
    split(project, pane, dir, shell);
  }

  function openMenu(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = {
      x: r.right - 200,
      y: r.bottom + 2,
      anchor: r,
      items: [
        { header: canRight ? 'Split right with…' : 'Split right — pane too narrow' },
        ...shellItems('row'),
        { separator: true },
        { header: canDown ? 'Split down with…' : 'Split down — pane too short' },
        ...shellItems('column'),
        { separator: true },
        { label: 'Find…', action: () => (store.searchPaneId = pane.id) },
        { label: 'Restart shell', action: () => restartPane(pane.id) },
        { label: 'Clear', action: () => terminals.get(pane.id)?.term.clear() },
        { separator: true },
        { label: onlyPane ? 'Close terminal' : 'Close pane', danger: true, action: () => void requestClosePane(project, pane.id) },
      ],
    };
  }
</script>

<div class="pane" bind:this={paneEl} class:active onmousedown={activate} role="presentation">
  <div class="header">
    <span class="shell" class:wsl={pane.shell.type === 'wsl'} title={shellLabel(pane.shell)}>{shellLabel(pane.shell)}</span>
    <span class="cwd" title={pane.cwd}><bdi>{displayCwd(pane.cwd)}</bdi></span>
    <span class="spacer"></span>
    <button class="icon split-btn" title={canRight ? 'Split right (same shell)' : 'Too narrow to split right'} aria-disabled={!canRight} onclick={() => canRight && doSplit('row')}><Icon name="splitRight" /></button>
    <button class="icon split-btn" title={canDown ? 'Split down (same shell)' : 'Too short to split down'} aria-disabled={!canDown} onclick={() => canDown && doSplit('column')}><Icon name="splitDown" /></button>
    <button class="icon" class:open={!!menu} title="Split with another shell, find, restart…" onclick={openMenu}><Icon name="more" /></button>
    <button class="icon close" title={onlyPane ? 'Close terminal' : 'Close pane'} onclick={() => requestClosePane(project, pane.id)}><Icon name="close" /></button>
  </div>
  <div class="body">
    <TerminalHost paneId={pane.id} {visible} onfocus={activate} />
    {#if store.searchPaneId === pane.id}
      <SearchBar paneId={pane.id} onclose={() => (store.searchPaneId = null)} />
    {/if}
    {#if exitCode !== undefined}
      <div class="exited">
        <span>Shell exited{exitCode >= 0 ? ` (code ${exitCode})` : ''}.</span>
        <button class="text" onclick={() => restartPane(pane.id)}><Icon name="restart" size={14} /> Restart</button>
        <button class="text" onclick={() => requestClosePane(project, pane.id)}><Icon name="close" size={14} /> Close pane</button>
      </div>
    {/if}
  </div>
</div>

{#if menu}
  <Menu {...menu} onclose={() => (menu = null)} />
{/if}

<style>
  .pane {
    container-type: inline-size;
    height: 100%;
    width: 100%;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    min-width: 0;
    min-height: 0;
  }
  .header {
    flex: none;
    height: 28px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px 0 10px;
    background: var(--header-bg);
    border-bottom: 1px solid var(--border);
    color: var(--muted);
    font-size: 12px;
    user-select: none;
  }
  .active .header {
    color: var(--fg);
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .shell {
    flex: 0 0 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .header .icon {
    flex: none;
  }
  .header .icon[aria-disabled='true'] {
    opacity: 0.35;
    cursor: default;
    background: none;
  }
  .header .icon.open {
    background: var(--hover-bg);
    color: var(--fg);
  }
  .header .close:hover {
    background: color-mix(in srgb, var(--danger) 25%, transparent);
    color: #ffb4b4;
  }
  /* Narrow panes: the split buttons move into the "…" menu (it has Split right/down), cwd hides. */
  @container (max-width: 240px) {
    .split-btn,
    .cwd {
      display: none;
    }
    .shell {
      flex-shrink: 1;
    }
  }
  .shell.wsl {
    color: var(--wsl);
  }
  .cwd {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
    text-align: left;
    opacity: 0.85;
  }
  .spacer {
    flex: 1 0 0;
  }
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .exited {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    display: flex;
    gap: 12px;
    align-items: center;
    padding: 6px 12px;
    background: var(--header-bg);
    border-top: 1px solid var(--border);
    color: var(--warn);
  }
</style>
