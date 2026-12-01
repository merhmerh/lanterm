<script lang="ts">
  import { onMount } from 'svelte';
  import { closeConfirm, init, openFirstPane, requestDeleteProject, store } from './lib/store.svelte';
  import { initCli } from './lib/cli';
  import { sameShell } from '@shared/types';
  import { themeVars } from '@shared/theme';
  import ConfirmDialog from './components/ConfirmDialog.svelte';
  import * as terminals from './lib/terminals';
  import { initUpdates } from './lib/updates.svelte';
  import Settings from './components/Settings.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import Tooltips from './components/Tooltips.svelte';
  import SplitView from './components/SplitView.svelte';

  let loaded = $state(false);

  onMount(() => {
    void init().then(() => {
      loaded = true;
      initCli();
    });
    initUpdates();

    // Re-fit terminals when the window moves to a monitor with a different scale factor.
    let mql: MediaQueryList | null = null;
    const watchDpr = () => {
      mql?.removeEventListener('change', onDpr);
      mql = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mql.addEventListener('change', onDpr);
    };
    const onDpr = () => {
      terminals.refitAll();
      watchDpr();
    };
    watchDpr();
    return () => mql?.removeEventListener('change', onDpr);
  });

  // Persist on every change (main debounces and writes atomically).
  $effect(() => {
    if (store.ui) window.lanterm.state.save($state.snapshot(store.ui));
  });

  // Apply font settings live.
  $effect(() => {
    const s = store.ui?.settings;
    if (s) terminals.applySettings({ ...s, defaultShell: s.defaultShell });
  });

  // User colors: set the overridden CSS variables on :root, drop the rest (back to app.css).
  let themed: string[] = [];
  $effect(() => {
    const c = store.ui?.settings.colors;
    if (!c) return;
    const vars = themeVars(c);
    const root = document.documentElement.style;
    for (const k of themed) if (!(k in vars)) root.removeProperty(k);
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    themed = Object.keys(vars);
  });

  // Window / taskbar title shows the visible project.
  $effect(() => {
    const p = store.ui?.projects.find((x) => x.id === store.ui?.visibleProjectId);
    document.title = p ? `${p.name} — Lanterm` : 'Lanterm';
  });

  // Focus the active pane of the visible project when switching projects.
  $effect(() => {
    const p = store.ui?.projects.find((x) => x.id === store.ui?.visibleProjectId);
    const id = p?.activePaneId;
    if (id && !store.renamingProjectId && !store.renamingPaneId && !store.settingsOpen && !store.confirm)
      requestAnimationFrame(() => {
        // A dialog may have opened since (e.g. clicking ✕ on an inactive pane): don't steal its focus.
        if (!store.confirm && !store.settingsOpen && !store.renamingProjectId && !store.renamingPaneId) terminals.focus(id);
      });
  });
</script>

<Tooltips />
{#if loaded && store.ui}
  <div class="app">
    <Sidebar />
    <main class="workspace">
      {#if !store.ui.projects.find((p) => p.id === store.ui?.visibleProjectId)?.root}
        <!-- No pane headers to act as the title bar: keep a draggable top strip. -->
        <div class="titlebar drag"></div>
      {/if}
      {#each store.ui.projects as p (p.id)}
        {#if store.awake[p.id]}
          {@const visible = p.id === store.ui.visibleProjectId}
          <section class="project" class:hidden={!visible} aria-hidden={!visible}>
            {#if p.root}
              <SplitView node={p.root} project={p} {visible} />
            {:else}
              {@const def = store.shells.find((s) => store.ui && sameShell(s.shell, store.ui.settings.defaultShell)) ?? store.shells[0]}
              <div class="empty">
                <h2>{p.name}</h2>
                <p class="muted">This {p.scratch ? 'workspace' : 'project'} has no terminals open.</p>
                {#if def}
                  <button class="primary big" onclick={() => openFirstPane(p, def.shell)}>Open {def.label}</button>
                {/if}
                <div class="choices">
                  {#each store.shells.filter((s) => s !== def) as s (s.label)}
                    <button class="text" onclick={() => openFirstPane(p, s.shell)}>{s.label}</button>
                  {/each}
                </div>
                {#if !p.scratch}
                  <button class="link danger" onclick={() => requestDeleteProject(p)}>Delete this project</button>
                {/if}
              </div>
            {/if}
          </section>
        {/if}
      {/each}
      {#if !store.ui.projects.some((p) => p.id === store.ui?.visibleProjectId)}
        <div class="empty">
          <p>No projects yet.</p>
          <p class="muted">Click <strong>+ New</strong> in the sidebar to create one.</p>
        </div>
      {/if}
      {#if store.settingsOpen}
        <Settings />
      {/if}
    </main>
  </div>
  {#if store.confirm}
    <!-- While a dialog is open the top row stays a title bar (drag, window buttons) but its own buttons are blocked. -->
    <div class="titlebar-cover drag" aria-hidden="true" onmousedown={(e) => e.preventDefault()}></div>
  {/if}
  {#if store.confirm}
    {@const c = store.confirm}
    {#key c}
      <ConfirmDialog
        title={c.title}
        message={c.message}
        confirmLabel={c.confirmLabel}
        danger={c.danger}
        onconfirm={c.onconfirm}
        onclose={closeConfirm}
      />
    {/key}
  {/if}
{/if}

<style>
  .app {
    display: flex;
    height: 100%;
  }
  .workspace {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .titlebar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: var(--titlebar-h);
    box-sizing: border-box;
    z-index: 3;
    background: var(--header-bg);
    /* Inset line instead of a border: keeps the full 34px for centring, so icons land on whole pixels. */
    box-shadow: inset 0 -1px 0 var(--border);
  }
  .titlebar-cover {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: var(--titlebar-h);
    z-index: 49;
    background: rgba(0, 0, 0, 0.45);
  }
  .project {
    position: absolute;
    inset: 0;
    display: flex;
  }
  .project.hidden {
    display: none;
  }
  .empty {
    margin: auto;
    text-align: center;
    color: var(--fg);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 24px;
  }
  .empty h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: #fff;
  }
  .empty p {
    margin: 0 0 6px;
  }
  .empty .big {
    padding: 8px 20px;
  }
  .empty .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: center;
  }
  .empty .choices:not(:empty)::before {
    content: 'or open';
    width: 100%;
    text-align: center;
    color: var(--muted);
    font-size: 12px;
  }
  .link {
    all: unset;
    margin-top: 14px;
    font-size: 12px;
    color: var(--muted);
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .link.danger:hover {
    color: var(--danger);
  }
  .link:focus-visible {
    outline: 1px solid var(--accent);
  }
  .muted {
    color: var(--muted);
  }
</style>
