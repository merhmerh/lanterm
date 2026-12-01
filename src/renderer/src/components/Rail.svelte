<script lang="ts">
  // Collapsed sidebar: a narrow rail of project badges so terminals get the full width.
  import type { Project } from '@shared/types';
  import { addProject, scratchProject, showProject, store, ui, userProjects } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import { tip } from '../lib/tooltip';
  import { restartToUpdate, updates } from '../lib/updates.svelte';
  import Menu, { type MenuItem } from './Menu.svelte';
  import { projectMenuItems } from '../lib/projectMenu';

  let menu = $state<{ anchor: Element; items: MenuItem[] } | null>(null);
  let menuFor = $state<string | null>(null);

  function openMenu(e: MouseEvent, p: Project) {
    e.preventDefault();
    menuFor = p.id;
    // Beside the rail, level with the badge, like the sidebar's menu.
    menu = {
      anchor: e.currentTarget as Element,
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

  /** Short badge label: "api-server" → "AS", "Project 15" → "P15", "lanterm" → "LA". */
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

</script>

<nav class="rail" aria-label="Projects">
  <div class="top drag">
    <button class="icon" {@attach tip('Expand sidebar')} aria-label="Expand sidebar" onclick={expand}><Icon name="sidebarOpen" /></button>
  </div>

  {#if scratch}
    <button
      class="badge quick"
      class:visible={scratch.id === visibleId}
      {@attach tip('Quick shell')}
      aria-label="Quick shell"
      onclick={() => showProject(scratch.id)}><Icon name="terminal" size={16} /></button
    >
  {/if}
  <div class="sep"></div>

  <div class="list">
    {#each projects as p (p.id)}
      {@const icon = p.icon}
      <button
        class="badge"
        class:visible={p.id === visibleId}
        class:menu-open={menuFor === p.id}
        style:--pc={p.color ?? null}
        class:colored={!!p.color}
        {@attach tip(p.name)}
        aria-label={p.name}
        onclick={() => showProject(p.id)}
        oncontextmenu={(e) => openMenu(e, p)}
      >
        {#if icon}<img class="picon" src={icon} alt="" draggable="false" />{:else}{labels.get(p.id)}{/if}
      </button>
    {/each}
  </div>

  <div class="bottom">
    <button
      class="badge add"
      {@attach tip('New project')}
      aria-label="New project"
      onclick={() => {
        expand();
        addProject();
      }}><Icon name="plus" size={16} /></button
    >
    {#if updates.status.state === 'ready'}
      <button class="icon update" {@attach tip(`Lanterm ${updates.status.version} is ready. Click to restart and update now, or it installs next time Lanterm starts.`)} aria-label="Restart to update" onclick={restartToUpdate}
        ><Icon name="update" /></button
      >
    {/if}
    <button class="icon settings" class:active={store.settingsOpen} {@attach tip('Settings')} aria-label="Settings" onclick={() => (store.settingsOpen = !store.settingsOpen)}
      ><Icon name="gear" /></button
    >
  </div>
</nav>

{#if menu}
  {#key menu}
  <Menu
    {...menu}
    side="right"
    onclose={() => {
      menu = null;
      menuFor = null;
    }}
  />
  {/key}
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
  .icon.update {
    color: var(--accent);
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
  .picon {
    width: 20px;
    height: 20px;
    object-fit: contain;
  }
  .badge.quick {
    margin-top: 2px;
    color: var(--muted);
  }
  .badge.colored {
    background: color-mix(in srgb, var(--pc) 28%, var(--input-bg));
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
