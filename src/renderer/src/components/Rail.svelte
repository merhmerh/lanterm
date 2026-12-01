<script lang="ts">
  // Collapsed sidebar: a narrow rail of project badges so terminals get the full width.
  import type { Project } from '@shared/types';
  import { addProject, scratchProject, showProject, store, ui, userProjects } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { projectMenuItems } from '../lib/projectMenu';

  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  let menuFor = $state<string | null>(null);

  function openMenu(e: MouseEvent, p: Project) {
    e.preventDefault();
    menuFor = p.id;
    // Beside the rail, level with the badge, like the sidebar's menu.
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = {
      x: r.right + 10,
      y: r.top - 4,
      items: projectMenuItems(p, {
        rename: () => {
          // Renaming happens in the full sidebar.
          expand();
          store.renamingProjectId = p.id;
        },
        deleteStart: () => (menuFor = p.id),
        deleteEnd: () => (menuFor = null),
      }),
    };
  }

  const projects = $derived(store.ui ? userProjects() : []);
  const scratch = $derived(store.ui ? scratchProject() : undefined);
  const visibleId = $derived(store.ui?.visibleProjectId ?? null);

  function expand() {
    ui().settings.sidebarCollapsed = false;
  }

  /** Short badge label: "api-server" → "AS", "Project 15" → "P15", "myterm" → "MY". */
  function initials(name: string): string {
    const words = name.split(/[\s\-_.]+/).filter(Boolean);
    const last = words[words.length - 1] ?? '';
    if (words.length > 1 && /^\d+$/.test(last)) return (words[0]![0]! + last.slice(0, 2)).toUpperCase();
    const s = words.length > 1 ? words[0]![0]! + words[1]![0]! : name.slice(0, 2);
    return s.toUpperCase();
  }

  /** Initials, made unique among the projects (falls back to more letters of the name). */
  const labels = $derived.by(() => {
    const out = new Map<string, string>();
    const used = new Map<string, number>();
    for (const p of projects) {
      let l = initials(p.name);
      if (used.has(l)) {
        const letters = p.name.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        const alt = [...letters.slice(1)].map((c) => letters[0] + c).find((c) => !used.has(c));
        l = alt ?? l;
      }
      used.set(l, 1);
      out.set(p.id, l);
    }
    return out;
  });

  function status(p: Project): string {
    if (!p.root) return 'no terminals open';
    return store.awake[p.id] ? 'running' : 'sleeping';
  }
</script>

<nav class="rail" aria-label="Projects">
  <div class="top drag">
    <button class="icon" title="Expand sidebar" aria-label="Expand sidebar" onclick={expand}><Icon name="sidebarOpen" /></button>
  </div>

  {#if scratch}
    <button
      class="badge quick"
      class:visible={scratch.id === visibleId}
      class:on={store.awake[scratch.id] && !!scratch.root}
      title="Quick shell"
      aria-label="Quick shell"
      onclick={() => showProject(scratch.id)}><Icon name="terminal" size={18} /></button
    >
  {/if}
  <div class="sep"></div>

  <div class="list">
    {#each projects as p (p.id)}
      <button
        class="badge"
        class:visible={p.id === visibleId}
        class:menu-open={menuFor === p.id}
        class:sleeping={!store.awake[p.id] || !p.root}
        style:--pc={p.color ?? null}
        class:colored={!!p.color}
        title="{p.name} — {status(p)}. Right-click for options."
        aria-label="{p.name}, {status(p)}"
        onclick={() => showProject(p.id)}
        oncontextmenu={(e) => openMenu(e, p)}
      >
        {labels.get(p.id)}
        {#if store.awake[p.id] && p.root}<span class="run"></span>{/if}
      </button>
    {/each}
  </div>

  <div class="bottom">
    <button
      class="badge add"
      title="New project"
      aria-label="New project"
      onclick={() => {
        expand();
        addProject();
      }}><Icon name="plus" size={16} /></button
    >
    <button class="icon settings" class:active={store.settingsOpen} title="Settings" aria-label="Settings" onclick={() => (store.settingsOpen = !store.settingsOpen)}
      ><Icon name="gear" /></button
    >
  </div>
</nav>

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
  .rail {
    flex: none;
    width: 52px;
    display: flex;
    flex-direction: column;
    align-items: center;
    background: var(--sidebar-bg);
    border-right: 1px solid var(--border);
    user-select: none;
    min-height: 0;
  }
  .top {
    flex: none;
    width: 100%;
    height: var(--titlebar-h);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .sep {
    flex: none;
    width: 24px;
    height: 1px;
    margin: 6px 0;
    background: var(--border-strong);
  }
  .list {
    flex: 1;
    min-height: 0;
    width: 100%;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 2px 0 8px;
    scrollbar-width: thin;
  }
  .list::-webkit-scrollbar {
    width: 4px;
  }
  .list::-webkit-scrollbar-thumb {
    border-radius: 2px;
    background: rgba(121, 121, 121, 0.5);
  }
  .bottom {
    flex: none;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 8px 0 10px;
    border-top: 1px solid var(--border);
  }
  .badge {
    all: unset;
    position: relative;
    flex: none;
    box-sizing: border-box;
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--fg);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
    cursor: pointer;
  }
  .badge.quick {
    margin-top: 2px;
    color: var(--muted);
  }
  .badge.quick.on {
    color: var(--running);
  }
  .badge.colored {
    background: color-mix(in srgb, var(--pc) 28%, var(--input-bg));
  }
  .badge.sleeping {
    color: var(--muted);
  }
  .badge:hover {
    background: var(--selected-bg);
    color: #fff;
  }
  .badge.menu-open {
    background: var(--selected-bg);
  }
  .badge.visible {
    background: var(--selected-bg);
    color: #fff;
    box-shadow: 0 0 0 2px var(--pc, var(--accent));
  }
  .badge:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .badge.add {
    background: none;
    border: 1px dashed var(--border-strong);
    color: var(--muted);
  }
  .badge.add:hover {
    border-color: var(--accent);
    color: var(--fg);
  }
  .run {
    position: absolute;
    right: -2px;
    bottom: -2px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--running);
    border: 2px solid var(--sidebar-bg);
  }
  .settings {
    flex: none;
    width: 30px;
    height: 30px;
  }
  .settings.active {
    background: var(--hover-bg);
    color: var(--fg);
  }
</style>
