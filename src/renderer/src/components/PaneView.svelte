<script lang="ts">
  import { shellLabel, type Pane, type Project, type ShellKind } from '@shared/types';
  import { displayCwd } from '@shared/cwd';
  import { requestClosePane, restartPane, setActivePane, setPaneName, split, store } from '../lib/store.svelte';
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

  const clip = (s: string) => (s.length > 32 ? s.slice(0, 31) + '…' : s);

  // Pane name ("dev server"): edited in place in the header; empty removes it.
  const renaming = $derived(store.renamingPaneId === pane.id);
  let nameValue = $state('');
  function startRename() {
    nameValue = pane.name ?? '';
    store.renamingPaneId = pane.id;
  }
  function endRename(save: boolean) {
    if (store.renamingPaneId !== pane.id) return;
    if (save) setPaneName(pane.id, nameValue);
    store.renamingPaneId = null;
    terminals.focus(pane.id);
  }
  const focusSelect = (el: HTMLInputElement) => {
    el.focus();
    el.select();
  };

  async function openMenu(e: MouseEvent) {
    const anchor = e.currentTarget as Element;
    const keyboard = e.detail === 0;
    // The command the pane is running (or ran last): "Restart" stops it with Ctrl+C and runs it again.
    const command = exitCode === undefined ? await window.lanterm.pty.command(pane.id) : null;
    menu = {
      anchor,
      keyboard,
      items: [
        { header: canRight ? 'Split right with…' : 'Split right — pane too narrow' },
        ...shellItems('row'),
        { separator: true },
        { header: canDown ? 'Split down with…' : 'Split down — pane too short' },
        ...shellItems('column'),
        { separator: true },
        // After the menu has closed and handed focus back, or the input would lose it at once.
        { label: pane.name ? 'Rename…' : 'Name this pane…', action: () => requestAnimationFrame(startRename) },
        { label: 'Find…', action: () => (store.searchPaneId = pane.id) },
        ...(command ? [{ label: `Restart “${clip(command)}”`, hint: 'stops and reruns', action: () => window.lanterm.pty.rerun(pane.id) }] : []),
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
    {#if renaming}
      <input
        class="name-edit no-drag"
        aria-label="Pane name"
        placeholder="Name, e.g. dev server"
        maxlength="60"
        bind:value={nameValue}
        {@attach focusSelect}
        onblur={() => endRename(true)}
        onkeydown={(e) => {
          if (e.key === 'Enter') endRename(true);
          else if (e.key === 'Escape') endRename(false);
        }}
      />
    {:else if pane.name}
      <span class="pane-name no-drag" {@attach tip(pane.name, clipped)} ondblclick={startRename} role="presentation">{pane.name}</span>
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
    {#if store.paneNotice[pane.id]}
      <div class="notice" role="status">{store.paneNotice[pane.id]}</div>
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
    flex: 0 1 auto;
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
  /* The pane's own name ("dev server"): leads the header, the shell label follows it. */
  .pane-name {
    /* The user's own label wins over the shell label and folder when space is short. */
    flex: 0 0 auto;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 2px 7px;
    border-radius: 4px;
    background: var(--hover-bg);
    color: var(--fg);
    font-weight: 600;
  }
  .name-edit {
    flex: 0 1 180px;
    min-width: 60px;
    height: 22px;
    box-sizing: border-box;
    padding: 0 6px;
    font: inherit;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--accent);
    border-radius: 4px;
    outline: none;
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
  /* A few seconds' answer to something run in the pane (e.g. `latm set-icon`). */
  .notice {
    position: absolute;
    right: 12px;
    bottom: 10px;
    z-index: 4;
    max-width: calc(100% - 24px);
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--header-bg);
    border: 1px solid var(--border-strong);
    color: var(--fg);
    font-size: 12px;
    pointer-events: none;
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
