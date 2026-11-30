<script lang="ts">
  import { tick } from 'svelte';
  import type { Project } from '@shared/types';
  import {
    addProject,
    deleteProject,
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

  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  let confirmDelete = $state<string | null>(null);
  let dragId = $state<string | null>(null);
  let dropIndex = $state<number | null>(null);
  let renameValue = $state('');

  const projects = $derived(store.ui ? userProjects() : []);
  const scratch = $derived(store.ui ? scratchProject() : undefined);
  const visibleId = $derived(store.ui?.visibleProjectId ?? null);

  $effect(() => {
    const id = store.renamingProjectId;
    if (!id) return;
    renameValue = projects.find((p) => p.id === id)?.name ?? '';
    void tick().then(() => {
      const input = document.querySelector<HTMLInputElement>('.sidebar input.rename');
      input?.focus();
      input?.select();
    });
  });

  function commitRename() {
    if (store.renamingProjectId) renameProject(store.renamingProjectId, renameValue);
    store.renamingProjectId = null;
  }

  function paneCount(p: Project) {
    return allPanes(p.root).length;
  }

  function openMenu(e: MouseEvent, p: Project, index: number) {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const last = projects.length - 1;
    menu = {
      x: r.left,
      y: r.bottom + 2,
      items: [
        { label: 'Rename', action: () => (store.renamingProjectId = p.id) },
        { label: 'Move up', disabled: index === 0, action: () => moveProject(p.id, index - 1) },
        { label: 'Move down', disabled: index === last, action: () => moveProject(p.id, index + 1) },
        {
          label: 'Sleep now (close shells)',
          disabled: !store.awake[p.id] || p.id === visibleId,
          action: () => sleepProject(p.id),
        },
        { separator: true },
        { header: 'Color' },
        ...COLORS.map((c) => ({ label: (p.color === c.value ? '✓ ' : '   ') + c.name, action: () => setProjectColor(p.id, c.value) })),
        { separator: true },
        { label: 'Delete project…', danger: true, action: () => (confirmDelete = p.id) },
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

<aside class="sidebar">
  {#if scratch}
    {@const awake = store.awake[scratch.id]}
    <div class="quick">
      <div class="item" class:visible={scratch.id === visibleId}>
        <button
          class="main"
          onclick={() => showProject(scratch.id)}
          title={awake ? 'Quick shell — a terminal that is not part of any project' : 'Quick shell — sleeping, click to wake'}
        >
          <span class="status quick-icon"><Icon name="terminal" size={15} /></span>
          <span class="name">Quick shell</span>
          {#if awake}<span class="mini-dot" title="Running"></span>{/if}
        </button>
      </div>
    </div>
  {/if}

  <div class="title">
    <span>Projects</span>
    <button class="icon" title="New project" onclick={addProject}><Icon name="plus" /></button>
  </div>

  <ul class="list" ondragover={(e) => e.preventDefault()} ondrop={onDrop}>
    {#each projects as p, i (p.id)}
      {@const awake = store.awake[p.id]}
      <li
        class="item"
        class:visible={p.id === visibleId}
        class:drop-before={dropIndex === i && dragId !== p.id}
        class:drop-after={dropIndex === projects.length && i === projects.length - 1}
        draggable={store.renamingProjectId !== p.id}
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
        <button
          class="main"
          onclick={() => showProject(p.id)}
          ondblclick={() => (store.renamingProjectId = p.id)}
          title={awake ? `${p.name} — ${paneCount(p)} pane(s), running` : `${p.name} — sleeping, click to wake`}
        >
          <span class="status" class:running={awake} style:--c={p.color ?? (awake ? 'var(--running)' : 'var(--muted)')}>
            {#if awake}<span class="dot"></span>{:else}<Icon name="sleep" size={13} />{/if}
          </span>
          {#if store.renamingProjectId === p.id}
            <input
              class="rename"
              bind:value={renameValue}
              onclick={(e) => e.stopPropagation()}
              onblur={commitRename}
              onkeydown={(e) => {
                if (e.key === 'Enter') commitRename();
                else if (e.key === 'Escape') store.renamingProjectId = null;
              }}
            />
          {:else}
            <span class="name">{p.name}</span>
          {/if}
        </button>
        <button class="icon more" title="Project options" onclick={(e) => openMenu(e, p, i)}><Icon name="more" /></button>

        {#if confirmDelete === p.id}
          <div class="confirm">
            <span>Delete “{p.name}”? Its shells will be closed.</span>
            <div class="row">
              <button class="text danger" onclick={() => { deleteProject(p.id); confirmDelete = null; }}>Delete</button>
              <button class="text" onclick={() => (confirmDelete = null)}>Cancel</button>
            </div>
          </div>
        {/if}
      </li>
    {/each}
  </ul>

  <button class="new" onclick={addProject}><Icon name="plus" size={14} /> New project</button>

  <div class="footer">
    <button class="text" title="Settings" onclick={() => (store.settingsOpen = true)}><Icon name="gear" /> Settings</button>
  </div>
</aside>

{#if menu}
  <Menu {...menu} onclose={() => (menu = null)} />
{/if}

<style>
  .sidebar {
    width: 210px;
    flex: none;
    display: flex;
    flex-direction: column;
    background: var(--sidebar-bg);
    border-right: 1px solid var(--border);
    user-select: none;
    min-height: 0;
  }
  .quick {
    padding: 8px 6px 6px;
    border-bottom: 1px solid var(--border);
  }
  .quick-icon {
    color: var(--fg);
  }
  .mini-dot {
    margin-left: auto;
    margin-right: 6px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--running);
    flex: none;
  }
  .title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 6px 6px 14px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0 6px;
    overflow-y: auto;
    min-height: 0;
  }
  .item {
    position: relative;
    display: flex;
    align-items: center;
    border-radius: 5px;
    margin-bottom: 1px;
  }
  .item:hover {
    background: var(--hover-bg);
  }
  .item.visible {
    background: var(--selected-bg);
    color: #fff;
  }
  .item.drop-before {
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .item.drop-after {
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .main {
    all: unset;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 4px 6px 8px;
    cursor: pointer;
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
  .status.running .dot {
    background: var(--c);
  }
  .status:not(.running) {
    color: var(--c);
    opacity: 0.8;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rename {
    flex: 1;
    min-width: 0;
    padding: 2px 4px;
    font: inherit;
    color: var(--fg);
    background: var(--input-bg);
    border: 1px solid var(--accent);
    border-radius: 3px;
    outline: none;
  }
  .more {
    opacity: 0;
  }
  .item:hover .more,
  .item.visible .more {
    opacity: 1;
  }
  .confirm {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: 20;
    padding: 8px;
    background: var(--menu-bg);
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
    color: var(--fg);
    font-size: 12px;
  }
  .confirm .row {
    display: flex;
    gap: 6px;
    margin-top: 6px;
  }
  .new {
    all: unset;
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 6px;
    padding: 6px 8px;
    border-radius: 5px;
    color: var(--muted);
    cursor: pointer;
  }
  .new:hover {
    background: var(--hover-bg);
    color: var(--fg);
  }
  .footer {
    margin-top: auto;
    padding: 6px;
    border-top: 1px solid var(--border);
  }
</style>
