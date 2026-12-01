<script lang="ts">
  import { tick } from 'svelte';
  import type { Project } from '@shared/types';
  import {
    addProject,
    requestDeleteProject,
    moveProject,
    renameProject,
    scratchProject,
    setProjectColor,
    showProject,
    sleepProject,
    store,
    userProjects,
  } from '../lib/store.svelte';
  import { allPanes } from '../lib/tree';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';

  const COLORS: { name: string; value: string | undefined }[] = [
    { name: 'No color', value: undefined },
    { name: 'Blue', value: '#3b8eea' },
    { name: 'Green', value: '#23d18b' },
    { name: 'Yellow', value: '#e5c07b' },
    { name: 'Orange', value: '#d19a66' },
    { name: 'Red', value: '#f14c4c' },
    { name: 'Purple', value: '#c678dd' },
  ];

  let menu = $state<{ x: number; y: number; anchor?: DOMRect; items: MenuItem[] } | null>(null);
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

  function openMenu(e: MouseEvent, p: Project, index: number, atPointer = false) {
    e.preventDefault();
    e.stopPropagation();
    const btn = (e.currentTarget as HTMLElement).closest('.item')?.querySelector('.more') as HTMLElement | null;
    const r = (atPointer ? null : btn?.getBoundingClientRect()) ?? new DOMRect(e.clientX, e.clientY, 0, 0);
    const last = projects.length - 1;
    menuFor = p.id;
    menu = {
      // Open to the right of the sidebar so it never covers the project list.
      x: atPointer ? e.clientX : r.right + 6,
      y: atPointer ? e.clientY : r.top - 4,
      anchor: atPointer ? undefined : r,
      items: [
        { label: 'Rename', action: () => (store.renamingProjectId = p.id) },
        { label: 'Move up', disabled: index === 0, action: () => moveProject(p.id, index - 1) },
        { label: 'Move down', disabled: index === last, action: () => moveProject(p.id, index + 1) },
        {
          label: 'Sleep now',
          hint: 'closes shells',
          disabled: !store.awake[p.id] || p.id === visibleId,
          action: () => sleepProject(p.id),
        },
        { separator: true },
        { header: 'Color' },
        {
          label: 'Color',
          swatches: COLORS.map((c) => ({ name: c.name, value: c.value, selected: p.color === c.value, action: () => setProjectColor(p.id, c.value) })),
        },
        { separator: true },
        {
          label: 'Delete project…',
          danger: true,
          action: () => {
            // Keep the row highlighted while the confirmation is open.
            menuFor = p.id;
            void requestDeleteProject(p, () => (menuFor = null));
          },
        },
      ],
    };
  }

  function openQuickMenu(e: MouseEvent, p: Project) {
    e.preventDefault();
    e.stopPropagation();
    const btn = (e.currentTarget as HTMLElement).closest('.item')?.querySelector('.more') as HTMLElement | null;
    const atPointer = e.type === 'contextmenu';
    const r = (atPointer ? null : btn?.getBoundingClientRect()) ?? new DOMRect(e.clientX, e.clientY, 0, 0);
    menuFor = p.id;
    menu = {
      x: atPointer ? e.clientX : r.right + 6,
      y: atPointer ? e.clientY : r.top - 4,
      anchor: atPointer ? undefined : r,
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

<aside class="sidebar" style:width="{width}px">
  {#if scratch}
    {@const on = running(scratch)}
    <div class="quick">
      <div class="item" class:visible={scratch.id === visibleId} class:menu-open={menuFor === scratch.id} oncontextmenu={(e) => openQuickMenu(e, scratch)} role="presentation">
        <button
          class="main"
          onclick={() => showProject(scratch.id)}
          title={on ? 'Quick shell — a terminal that is not part of any project' : 'Quick shell — click to open'}
        >
          <span class="status quick-icon" class:on><Icon name="terminal" size={15} /></span>
          <span class="name">Quick shell</span>
        </button>
        <button class="icon more" title="Quick shell options" aria-label="Quick shell options" onclick={(e) => openQuickMenu(e, scratch)}><Icon name="more" /></button>
      </div>
    </div>
  {/if}

  <div class="title">
    <span>Projects</span>
    <button
      class="add"
      title="Create a new project"
      onclick={() => {
        filter = '';
        addProject();
      }}
    ><Icon name="plus" size={14} /> New</button>
  </div>

  {#if showFilter}
    <div class="filter">
      <Icon name="search" size={13} />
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
        <button class="icon clear" title="Clear filter" aria-label="Clear filter" onclick={() => ((filter = ''), filterEl?.focus())}><Icon name="close" size={12} /></button>
      {/if}
    </div>
  {/if}

  <ul class="list" bind:this={listEl} ondragover={(e) => e.preventDefault()} ondrop={onDrop}>
    {#each shown as p (p.id)}
      {@const i = projects.indexOf(p)}
      {@const awake = running(p)}
      <li
        class="item"
        data-project-id={p.id}
        style:--pc={p.color ?? null}
        class:colored={!!p.color}
        class:visible={p.id === visibleId}
        class:menu-open={menuFor === p.id}
        class:dragging={dragId === p.id}
        class:drop-before={dropIndex === i && dragId !== p.id}
        class:drop-after={dropIndex === projects.length && i === projects.length - 1}
        draggable={store.renamingProjectId !== p.id && !filter}
        oncontextmenu={(e) => openMenu(e, p, i, true)}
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
            <span class="status" class:running={awake} style:--c={p.color ?? (awake ? 'var(--running)' : 'var(--muted)')}>
              {#if awake}<span class="dot"></span>{:else if !p.root}<span class="ring"></span>{:else}<Icon name="sleep" size={13} />{/if}
            </span>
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
            title={!p.root
              ? `${p.name} — no terminals open`
              : awake
                ? `${p.name} — ${paneCount(p)} terminal${paneCount(p) === 1 ? '' : 's'} running. Double-click to rename.`
                : `${p.name} — sleeping, click to wake`}
          >
            <span class="status" class:running={awake} style:--c={p.color ?? (awake ? 'var(--running)' : 'var(--muted)')}>
              {#if awake}<span class="dot"></span>{:else if !p.root}<span class="ring"></span>{:else}<Icon name="sleep" size={13} />{/if}
            </span>
            <span class="name">{p.name}</span>
          </button>
          <button class="icon more" title="Rename, color, delete…" aria-label="Project options for {p.name}" onclick={(e) => openMenu(e, p, i)}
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

  <div class="resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize" onpointerdown={startResize}></div>

  <div class="footer">
    <button class="footer-btn" class:active={store.settingsOpen} onclick={() => (store.settingsOpen = true)}><Icon name="gear" /> Settings</button>
  </div>
</aside>

{#if menu}
  <Menu
    {...menu}
    onclose={() => {
      menu = null;
      menuFor = null;
    }}
  />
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
    padding: 8px 8px 8px;
    border-bottom: 1px solid var(--border);
  }
  .quick-icon {
    color: var(--muted);
  }
  .quick-icon.on {
    color: var(--running);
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
    top: 0;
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
  .add:hover {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
  }
  .add:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: 1px;
  }
  .list {
    flex: 1;
    list-style: none;
    margin: 0;
    padding: 2px 8px 8px;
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
  .item.visible::before {
    content: '';
    position: absolute;
    left: 0;
    top: 7px;
    bottom: 7px;
    width: 3px;
    border-radius: 2px;
    background: var(--pc, var(--accent));
    opacity: 1;
  }
  .item.colored:not(.visible)::before {
    content: '';
    position: absolute;
    left: 0;
    top: 7px;
    bottom: 7px;
    width: 3px;
    border-radius: 2px;
    background: var(--pc);
    opacity: 0.75;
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
  .status {
    width: 14px;
    display: flex;
    justify-content: center;
    color: var(--muted);
    flex: none;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--c) 25%, transparent);
  }
  .ring {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    border: 1.5px solid var(--c);
  }
  .status:not(.running) {
    color: var(--c);
    opacity: 0.85;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .item:not(.visible) .main:has(.status:not(.running)) .name {
    color: var(--muted);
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
  .footer {
    flex: none;
    padding: 6px 8px;
    border-top: 1px solid var(--border);
  }
  .footer-btn {
    all: unset;
    box-sizing: border-box;
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    height: 30px;
    padding: 0 10px;
    border-radius: 6px;
    color: var(--fg);
    cursor: pointer;
  }
  .footer-btn:hover,
  .footer-btn.active {
    background: var(--hover-bg);
  }
  .footer-btn:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }
</style>
