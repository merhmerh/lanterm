<script lang="ts">
  import { tick } from 'svelte';
  import type { Project } from '@shared/types';
  import {
    addProject,
    addProjectFromFolder,
    moveProject,
    renameProject,
    scratchProject,
    showProject,
    sleepProject,
    store,
    ui,
    userProjects,
  } from '../lib/store.svelte';
  import { allPanes } from '../lib/tree';
  import Icon from './Icon.svelte';
  import { tip } from '../lib/tooltip';
  import { restartToUpdate, updates } from '../lib/updates.svelte';
  import Rail from './Rail.svelte';
  import AppMark from './AppMark.svelte';
  import { projectMenuItems } from '../lib/projectMenu';
  import Menu, { type MenuAnchor, type MenuItem } from './Menu.svelte';


  let menu = $state<{ anchor: MenuAnchor; side: 'right' | 'bottom'; keyboard: boolean; items: MenuItem[] } | null>(null);
  let menuFor = $state<string | null>(null);
  let filter = $state('');
  let filterEl = $state<HTMLInputElement>();
  const FILTER_FROM = 10;
  let dragId = $state<string | null>(null);
  let dropIndex = $state<number | null>(null);
  let renameValue = $state('');
  let listEl = $state<HTMLUListElement>();

  const projects = $derived(store.ui ? userProjects() : []);
  const showFilter = $derived(projects.length > FILTER_FROM || filter !== '');
  const shown = $derived(
    filter.trim() ? projects.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase())) : projects,
  );
  let winW = $state(window.innerWidth);
  // Never let the sidebar take more than 40% of the window (saved width is kept for wider windows).
  const collapsed = $derived(!!store.ui?.settings.sidebarCollapsed);
  const width = $derived(Math.max(160, Math.min(store.ui?.settings.sidebarWidth ?? 220, Math.round(winW * 0.4))));

  /** "Running" = shells alive. A woken project with no panes has nothing running. */
  function running(p: Project): boolean {
    return !!store.awake[p.id] && p.root !== null;
  }

  function startResize(e: PointerEvent) {
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const s = store.ui?.settings;
    if (!s) return;
    const x0 = e.clientX;
    const w0 = width; // the width on screen (the saved one may be clamped)
    document.body.classList.add('resizing-col');
    const max = Math.max(160, Math.min(480, Math.round(window.innerWidth * 0.4)));
    const move = (ev: PointerEvent) => (s.sidebarWidth = Math.round(Math.max(160, Math.min(max, w0 + ev.clientX - x0))));
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-col');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }
  const scratch = $derived(store.ui ? scratchProject() : undefined);
  const visibleId = $derived(store.ui?.visibleProjectId ?? null);

  $effect(() => {
    const id = store.renamingProjectId;
    if (!id) return;
    renameValue = projects.find((p) => p.id === id)?.name ?? '';
    void tick().then(() => {
      const input = document.querySelector<HTMLInputElement>('.sidebar input.rename');
      input?.scrollIntoView({ block: 'nearest' });
      input?.focus();
      input?.select();
    });
  });

  // A project being renamed must be visible: drop a filter that hides it.
  $effect(() => {
    const id = store.renamingProjectId;
    if (id && filter && !shown.some((p) => p.id === id)) filter = '';
  });

  // Keep the visible project in view when it changes (e.g. after creating one).
  $effect(() => {
    const id = visibleId;
    if (!id || !listEl) return;
    void tick().then(() => listEl?.querySelector(`[data-project-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
  });

  function commitRename() {
    if (store.renamingProjectId) renameProject(store.renamingProjectId, renameValue);
    store.renamingProjectId = null;
  }

  function paneCount(p: Project) {
    return allPanes(p.root).length;
  }

  /** Beside the row's "…" button (to the right, so it never covers the list), or at the pointer for a right-click. */
  function placeMenu(e: MouseEvent, atPointer: boolean): Pick<NonNullable<typeof menu>, 'anchor' | 'side' | 'keyboard'> {
    e.preventDefault();
    e.stopPropagation();
    const btn = (e.currentTarget as HTMLElement).closest('.item')?.querySelector('.more');
    if (atPointer || !btn) return { anchor: { x: e.clientX, y: e.clientY }, side: 'bottom', keyboard: false };
    return { anchor: btn, side: 'right', keyboard: e.detail === 0 };
  }

  function openAddMenu(e: MouseEvent) {
    menu = {
      anchor: e.currentTarget as HTMLElement,
      side: 'bottom',
      keyboard: e.detail === 0,
      items: [
        {
          label: 'New project from folder…',
          action: () => {
            filter = '';
            void addProjectFromFolder();
          },
        },
      ],
    };
  }

  function openMenu(e: MouseEvent, p: Project, atPointer = false) {
    menuFor = p.id;
    menu = {
      ...placeMenu(e, atPointer),
      items: projectMenuItems(p, {
        rename: () => (store.renamingProjectId = p.id),
        // Keep the row highlighted while the confirmation is open.
        deleteStart: () => (menuFor = p.id),
        deleteEnd: () => (menuFor = null),
      }),
    };
  }

  function openQuickMenu(e: MouseEvent, p: Project) {
    menuFor = p.id;
    menu = {
      ...placeMenu(e, e.type === 'contextmenu'),
      items: [
        { label: 'Open', action: () => showProject(p.id) },
        { label: 'Sleep now', hint: 'closes shells', disabled: !running(p) || p.id === visibleId, action: () => sleepProject(p.id) },
      ],
    };
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    if (dragId !== null && dropIndex !== null) {
      const from = projects.findIndex((p) => p.id === dragId);
      moveProject(dragId, dropIndex > from ? dropIndex - 1 : dropIndex);
    }
    dragId = null;
    dropIndex = null;
  }
</script>

<svelte:window onresize={() => (winW = window.innerWidth)} />

{#if collapsed}
  <Rail />
{:else}
<aside class="sidebar" style:width="{width}px">
  <div class="top drag">
    <span class="brand" aria-hidden="true"><AppMark size={16} /><span>Lanterm</span></span>
    {#if updates.status.state === 'ready'}<button class="icon update" {@attach tip(`Lanterm ${updates.status.version} is ready. Click to restart and update now, or it installs next time Lanterm starts.`)} aria-label="Restart to update" onclick={restartToUpdate}><Icon name="update" /></button>{/if}
    <button class="icon" class:active={store.settingsOpen} {@attach tip('Settings')} aria-label="Settings" onclick={() => (store.settingsOpen = !store.settingsOpen)}><Icon name="gear" /></button>
    <button class="icon" {@attach tip('Collapse sidebar')} aria-label="Collapse sidebar" onclick={() => ui().settings.sidebarCollapsed = true}><Icon name="sidebar" /></button>
  </div>

  {#if scratch}
    <div class="quick">
      <div class="item" class:visible={scratch.id === visibleId} class:menu-open={menuFor === scratch.id} oncontextmenu={(e) => openQuickMenu(e, scratch)} role="presentation">
        <button
          class="main"
          onclick={() => showProject(scratch.id)}
        >
          <span class="quick-icon"><Icon name="terminal" size={16} /></span>
          <span class="name">Quick shell</span>
        </button>
        <button class="icon more" {@attach tip('More')} aria-label="Quick shell options" onclick={(e) => openQuickMenu(e, scratch)}><Icon name="more" /></button>
      </div>
    </div>
  {/if}

  <div class="title">
    <span>Projects</span>
    <span class="add-group">
      <button
        class="add"
        onclick={() => {
          filter = '';
          addProject();
        }}
      ><Icon name="plus" size={16} /> New</button
      ><button class="add-more" {@attach tip('More ways to add')} aria-label="More ways to add a project" onclick={openAddMenu}
        ><Icon name="down" size={14} /></button
      >
    </span>
  </div>

  {#if showFilter}
    <div class="filter">
      <Icon name="search" size={16} />
      <input
        bind:this={filterEl}
        bind:value={filter}
        placeholder="Filter projects"
        aria-label="Filter projects"
        onkeydown={(e) => {
          if (e.key === 'Escape') filter = '';
          else if (e.key === 'Enter' && shown[0]) showProject(shown[0].id);
        }}
      />
      {#if filter}
        <button class="icon clear" {@attach tip('Clear filter')} aria-label="Clear filter" onclick={() => ((filter = ''), filterEl?.focus())}><Icon name="close" size={16} /></button>
      {/if}
    </div>
  {/if}

  <ul class="list" bind:this={listEl} ondragover={(e) => e.preventDefault()} ondrop={onDrop}>
    {#each shown as p (p.id)}
      {@const i = projects.indexOf(p)}
      {@const icon = p.icon}
      <li
        class="item"
        data-project-id={p.id}
        style:--pc={p.color ?? null}
        class:visible={p.id === visibleId}
        class:menu-open={menuFor === p.id}
        class:dragging={dragId === p.id}
        class:drop-before={dropIndex === i && dragId !== p.id}
        class:drop-after={dropIndex === projects.length && i === projects.length - 1}
        draggable={store.renamingProjectId !== p.id && !filter}
        oncontextmenu={(e) => openMenu(e, p, true)}
        ondragstart={(e) => {
          dragId = p.id;
          e.dataTransfer?.setData('text/plain', p.id);
        }}
        ondragover={(e) => {
          e.preventDefault();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          dropIndex = e.clientY > r.top + r.height / 2 ? i + 1 : i;
        }}
        ondragend={() => {
          dragId = null;
          dropIndex = null;
        }}
      >
        {#if store.renamingProjectId === p.id}
          <div class="main">
            {#if icon}<img class="picon" src={icon} alt="" draggable="false" />{:else if p.color}<span class="swatch" aria-hidden="true"></span>{/if}
            <input
              class="rename"
              aria-label="Project name"
              bind:value={renameValue}
              onblur={commitRename}
              onkeydown={(e) => {
                if (e.key === 'Enter') commitRename();
                else if (e.key === 'Escape') store.renamingProjectId = null;
              }}
            />
          </div>
        {:else}
          <button
            class="main"
            onclick={() => showProject(p.id)}
            ondblclick={() => (store.renamingProjectId = p.id)}
          >
            {#if icon}<img class="picon" src={icon} alt="" draggable="false" />{:else if p.color}<span class="swatch" aria-hidden="true"></span>{/if}
            <span class="name">{p.name}</span>
          </button>
          <button class="icon more" {@attach tip('More')} aria-label="Project options for {p.name}" onclick={(e) => openMenu(e, p)}
            ><Icon name="more" /></button
          >
        {/if}
      </li>
    {:else}
      {#if filter}
        <li class="empty-list">No project matches “{filter}”.</li>
      {:else}
        <li class="empty-list">No projects yet.<br />Click <strong>+ New</strong> to create one.</li>
      {/if}
    {/each}
  </ul>

  <div class="resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" onpointerdown={startResize}></div>

</aside>
{/if}

{#if menu}
  {#key menu}
  <Menu
    {...menu}
    onclose={() => {
      menu = null;
      menuFor = null;
    }}
  />
  {/key}
{/if}

<style>
  .sidebar {
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    background: var(--sidebar-bg);
    border-right: 1px solid var(--border);
    user-select: none;
    min-height: 0;
  }
  .quick {
    padding: 2px 8px 8px;
    border-bottom: 1px solid var(--border);
  }
  .quick-icon {
    display: flex;
    color: var(--muted);
  }
  .filter {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 8px 6px;
    padding: 0 4px 0 8px;
    height: 28px;
    border-radius: 6px;
    background: var(--input-bg);
    border: 1px solid transparent;
    color: var(--muted);
  }
  .filter:focus-within {
    border-color: var(--accent);
  }
  .filter input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--fg);
    font: inherit;
  }
  .filter .clear {
    width: 20px;
    height: 20px;
  }
  .resizer {
    position: absolute;
    top: var(--titlebar-h);
    bottom: 0;
    right: -3px;
    width: 6px;
    cursor: col-resize;
    z-index: 5;
  }
  .resizer:hover,
  .resizer:active {
    background: linear-gradient(to right, transparent 2px, var(--accent) 2px, var(--accent) 4px, transparent 4px);
  }
  .title {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 8px 6px 16px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .add {
    all: unset;
    box-sizing: border-box;
    /* Fixed width: a text-sized button sits at a fractional x and blurs its icon. */
    width: 62px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px 3px 6px;
    border-radius: 5px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: normal;
    text-transform: none;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    cursor: pointer;
  }
  .add:hover,
  .add-more:hover {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  .add:focus-visible,
  .add-more:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: 1px;
  }
  /* "+ New" with a small arrow for other ways to add (New project from folder…). */
  .add-group {
    display: inline-flex;
  }
  .add-group .add {
    border-radius: 5px 0 0 5px;
  }
  .add-more {
    all: unset;
    box-sizing: border-box;
    width: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    align-self: stretch;
    border-radius: 0 5px 5px 0;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--border-strong);
    border-left: none;
    cursor: pointer;
  }
  .list {
    flex: 1;
    list-style: none;
    margin: 0;
    /* Right padding + the 6px scrollbar gutter = 8px, so rows line up with the filter box and New. */
    padding: 2px 2px 8px 8px;
    overflow-y: auto;
    min-height: 0;
    scrollbar-gutter: stable;
  }
  .list::-webkit-scrollbar {
    width: 6px;
  }
  .list::-webkit-scrollbar-thumb {
    border-radius: 3px;
    background: transparent;
  }
  .list:hover::-webkit-scrollbar-thumb {
    background: rgba(121, 121, 121, 0.45);
  }
  .item {
    position: relative;
    display: flex;
    align-items: center;
    height: 30px;
    padding-right: 4px;
    border-radius: 6px;
    margin-bottom: 2px;
    color: var(--fg);
  }
  .item:hover {
    background: var(--hover-bg);
  }
  .item.visible {
    background: var(--selected-bg);
    color: #fff;
  }
  .item.dragging {
    opacity: 0.5;
  }
  .item.drop-before {
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .item.drop-after {
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .main {
    all: unset;
    box-sizing: border-box;
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 0 4px 0 10px;
    border-radius: 6px;
    cursor: pointer;
  }
  .main:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }
  /* A project's own color (chosen in its menu); projects without one show nothing. */
  .swatch {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--pc);
  }
  /* The project's icon (Set icon… or `latm set-icon`); replaces the color dot. */
  .picon {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0 -4px;
    object-fit: contain;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .item:hover .name {
    color: var(--fg);
  }
  .item.visible .name {
    color: #fff;
  }
  .rename {
    flex: 1;
    min-width: 0;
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
  .more {
    opacity: 0;
  }
  .item:hover .more,
  .item.visible .more,
  .item.menu-open .more,
  .more:focus-visible {
    opacity: 1;
  }
  .item.menu-open .more {
    background: var(--hover-bg);
    color: var(--fg);
  }
  .empty-list {
    padding: 14px 8px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
    text-align: center;
  }
  .top {
    flex: none;
    box-sizing: border-box;
    height: var(--titlebar-h);
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 6px 0 14px;
  }
  .brand {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .top .icon.update {
    color: var(--accent);
  }
  .top .icon.active {
    background: var(--hover-bg);
    color: var(--fg);
  }
</style>
