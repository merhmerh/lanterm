<script lang="ts">
  import { onMount } from 'svelte';
  import { init, openFirstPane, store } from './lib/store.svelte';
  import * as terminals from './lib/terminals';
  import Settings from './components/Settings.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import SplitView from './components/SplitView.svelte';

  let loaded = $state(false);

  onMount(() => {
    void init().then(() => (loaded = true));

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
    if (store.ui) window.myterm.state.save($state.snapshot(store.ui));
  });

  // Apply font settings live.
  $effect(() => {
    const s = store.ui?.settings;
    if (s) terminals.applySettings({ ...s, defaultShell: s.defaultShell });
  });

  // Window / taskbar title shows the visible project.
  $effect(() => {
    const p = store.ui?.projects.find((x) => x.id === store.ui?.visibleProjectId);
    document.title = p ? `${p.name} — myterm` : 'myterm';
  });

  // Focus the active pane of the visible project when switching projects.
  $effect(() => {
    const p = store.ui?.projects.find((x) => x.id === store.ui?.visibleProjectId);
    const id = p?.activePaneId;
    if (id && !store.renamingProjectId && !store.settingsOpen) requestAnimationFrame(() => terminals.focus(id));
  });
</script>

{#if loaded && store.ui}
  <div class="app">
    <Sidebar />
    <main class="workspace">
      {#each store.ui.projects as p (p.id)}
        {#if store.awake[p.id]}
          {@const visible = p.id === store.ui.visibleProjectId}
          <section class="project" class:hidden={!visible} aria-hidden={!visible}>
            {#if p.root}
              <SplitView node={p.root} project={p} {visible} />
            {:else}
              <div class="empty">
                <p>No terminals in <strong>{p.name}</strong>.</p>
                <div class="choices">
                  {#each store.shells as s (s.label)}
                    <button class="text" onclick={() => openFirstPane(p, s.shell)}>Open {s.label}</button>
                  {/each}
                </div>
              </div>
            {/if}
          </section>
        {/if}
      {/each}
      {#if !store.ui.projects.some((p) => p.id === store.ui?.visibleProjectId)}
        <div class="empty">
          <p>No projects yet.</p>
          <p class="muted">Click <strong>New project</strong> in the sidebar to start.</p>
        </div>
      {/if}
    </main>
  </div>
  {#if store.settingsOpen}
    <Settings />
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
  .empty .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: center;
    margin-top: 12px;
  }
  .muted {
    color: var(--muted);
  }
</style>
