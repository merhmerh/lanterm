<script lang="ts">
  import { shellLabel, type Pane, type Project, type ShellKind } from '@shared/types';
  import { displayCwd } from '@shared/cwd';
  import { requestClosePane, restartPane, setActivePane, split, store } from '../lib/store.svelte';
  import * as terminals from '../lib/terminals';
  import Icon from './Icon.svelte';
  import { clipped, tip } from '../lib/tooltip';
  import Menu, { type MenuItem } from './Menu.svelte';
  import SearchBar from './SearchBar.svelte';
  import TerminalHost from './TerminalHost.svelte';

  let {
    pane,
    project,
    visible,
    titlebar = false,
    controls = false,
    first = false,
  }: {
    pane: Pane;
    project: Project;
    visible: boolean;
    /** Header sits in the window's top row: it drags the window. */
    titlebar?: boolean;
    /** Header is under the native window buttons: leave room for them. */
    controls?: boolean;
    /** Top-left pane: shows the project name in the top row while the sidebar is collapsed. */
    first?: boolean;
  } = $props();

  const showProjectName = $derived(first && !!store.ui?.settings.sidebarCollapsed);

  /** Compact shell tag for cramped headers. */
  function shellShort(s: Pane['shell']): string {
    if (s.type === 'cmd') return 'cmd';
    if (s.type === 'wsl') return s.distro.length > 6 ? s.distro.slice(0, 5) + '…' : s.distro;
    return s.exe === 'pwsh' ? 'PS' : 'PS 5';
  }
  let menu = $state<{ anchor: Element; keyboard: boolean; items: MenuItem[] } | null>(null);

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
    menu = {
      anchor: e.currentTarget as Element,
      keyboard: e.detail === 0,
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

<div class="pane" bind:this={paneEl} class:active class:framed={active && !onlyPane} onmousedown={activate} role="presentation">
  <div class="header" class:drag={titlebar} class:controls class:has-chip={showProjectName}>
    {#if showProjectName}
      <span class="project-name no-drag" {@attach tip(project.name, clipped)} style:--pc={project.color ?? null}>{project.name}</span>
      <span class="crumb" aria-hidden="true">›</span>
    {/if}
    <span class="shell no-drag" class:wsl={pane.shell.type === 'wsl'} {@attach tip(shellLabel(pane.shell), (el) => clipped(el) || !el.querySelector<HTMLElement>('.long')?.offsetParent)}
      ><span class="long">{shellLabel(pane.shell)}</span><span class="short">{shellShort(pane.shell)}</span></span
    >
    <span class="cwd no-drag" {@attach tip(pane.cwd || '~', clipped)}><bdi>{displayCwd(pane.cwd)}</bdi></span>
    <span class="spacer"></span>
    <button class="icon split-btn" {@attach tip(canRight ? 'Split right' : 'Too narrow to split')} aria-disabled={!canRight} onclick={() => canRight && doSplit('row')}><Icon name="splitRight" /></button>
    <button class="icon split-btn" {@attach tip(canDown ? 'Split down' : 'Too short to split')} aria-disabled={!canDown} onclick={() => canDown && doSplit('column')}><Icon name="splitDown" /></button>
    <button class="icon" class:open={!!menu} {@attach tip('More')} onclick={openMenu}><Icon name="more" /></button>
    <button class="icon close" {@attach tip(onlyPane ? 'Close terminal' : 'Close pane')} onclick={() => requestClosePane(project, pane.id)}><Icon name="close" /></button>
  </div>
  <div class="body">
    <TerminalHost paneId={pane.id} {visible} onfocus={activate} />
    {#if store.searchPaneId === pane.id}
      <SearchBar paneId={pane.id} onclose={() => (store.searchPaneId = null)} />
    {/if}
    {#if exitCode !== undefined}
      <div class="exited">
        <span>Shell exited{exitCode >= 0 ? ` (code ${exitCode})` : ''}.</span>
        <button class="text" onclick={() => restartPane(pane.id)}><Icon name="restart" size={16} /> Restart</button>
        <button class="text" onclick={() => requestClosePane(project, pane.id)}><Icon name="close" size={16} /> Close pane</button>
      </div>
    {/if}
  </div>
</div>

{#if menu}
  {#key menu}
  <Menu {...menu} align="end" onclose={() => (menu = null)} />
  {/key}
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
    box-sizing: border-box;
    height: var(--titlebar-h);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 4px 0 10px;
    background: var(--header-bg);
    /* Inset line instead of a border: keeps the full 34px for centring, so icons land on whole pixels. */
    box-shadow: inset 0 -1px 0 var(--border);
    color: var(--muted);
    font-size: 12px;
    user-select: none;
  }
  .active .header {
    color: var(--fg);
  }
  /* Active pane (only marked when there are several): accent underline on its header. Drawn as an inset
     shadow in place of the header's bottom line, so nothing moves when the focus changes. */
  .framed .header {
    box-shadow: inset 0 -2px 0 var(--accent);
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
  /* The header's 6px gap is for text; its buttons sit closer together (2px). */
  .header .icon + .icon {
    margin-left: -4px;
  }
  .header.controls {
    position: relative;
    padding-right: calc(var(--wco-right) + 14px);
  }
  /* Separates the pane's own buttons from the window's min/max/close. */
  .header.controls::after {
    content: '';
    position: absolute;
    right: calc(var(--wco-right) + 6px);
    top: 8px;
    bottom: 8px;
    width: 1px;
    background: var(--muted);
    opacity: 0.45;
  }
  .project-name {
    flex: 0 1 auto;
    min-width: 28px;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 2px 8px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--pc, var(--accent)) 22%, transparent);
    color: #fff;
    font-weight: 600;
  }
  .crumb {
    flex: none;
    color: var(--muted);
  }
  .shell .short {
    display: none;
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
    .shell .long {
      display: none;
    }
    .shell .short {
      display: inline;
    }
    .crumb {
      display: none;
    }
    /* The chip gives way before the shell tag. */
    .header.has-chip .shell {
      flex-shrink: 0;
    }
  }
  /* Header also carrying the project chip: compact earlier so … and ✕ always fit. */
  @container (max-width: 360px) {
    .header.has-chip .split-btn[aria-disabled='true'],
    .header.has-chip .cwd {
      display: none;
    }
    .header.has-chip .shell .long {
      display: none;
    }
    .header.has-chip .shell .short {
      display: inline;
    }
  }
  @container (max-width: 380px) {
    .header.controls .split-btn,
    .header.controls .cwd {
      display: none;
    }
    .header.controls .shell {
      flex-shrink: 1;
    }
    .header.controls .shell .long {
      display: none;
    }
    .header.controls .shell .short {
      display: inline;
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
