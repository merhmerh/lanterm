<script lang="ts">
  // Settings page: covers the terminal area (the sidebar stays usable). Changes apply live.
  import { onMount } from 'svelte';
  import { sameShell, shellLabel } from '@shared/types';
  import { store, ui } from '../lib/store.svelte';
  import { confirmStopShells, restartToUpdate, updates } from '../lib/updates.svelte';
  import { monospaceFonts } from '../lib/fonts';
  import Icon from './Icon.svelte';
  import NumberInput from './NumberInput.svelte';
  import Select from './Select.svelte';
  import Switch from './Switch.svelte';
  import ColorField from './ColorField.svelte';
  import { THEME_DEFAULTS, themeVars, type ThemeKey } from '@shared/theme';
  import { tip } from '../lib/tooltip';

  // Installed monospace fonts by plain name; the CSS font stack is built here.
  const stackFor = (name: string) => `'${name.replace(/'/g, '')}', Consolas, 'Courier New', monospace`;
  /** First family of a CSS font stack, unquoted. */
  const primaryFont = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');

  const s = $derived(ui().settings);
  const current = $derived(primaryFont(s.fontFamily));
  let fonts = $state<string[] | null>(null);
  void monospaceFonts().then((f) => (fonts = f));
  // Always offer the current font, even if it isn't detected (e.g. uninstalled since).
  const fontItems = $derived(
    (fonts === null ? [current] : fonts.includes(current) ? fonts : [current, ...fonts]).map((f) => ({ value: f, label: f })),
  );
  const defaultShellIndex = $derived(store.shells.findIndex((o) => sameShell(o.shell, s.defaultShell)));
  const shellItems = $derived([
    ...(defaultShellIndex < 0 ? [{ value: '-1', label: shellLabel(s.defaultShell) }] : []),
    ...store.shells.map((o, i) => ({ value: String(i), label: o.label })),
  ]);
  let page: HTMLElement;

  // Command line: whether `latm` is on the user PATH (read from Windows, not stored in Lanterm).
  let cliOnPath = $state<boolean | null>(null);
  let cliBusy = $state(false);
  let cliError = $state('');
  void window.lanterm.cli.pathGet().then((v) => (cliOnPath = v));
  async function setCliOnPath(on: boolean) {
    cliBusy = true;
    cliError = '';
    try {
      cliOnPath = await window.lanterm.cli.pathSet(on);
    } catch {
      cliError = 'Windows did not let Lanterm change your PATH.';
      cliOnPath = await window.lanterm.cli.pathGet();
    } finally {
      cliBusy = false;
    }
  }

  const colorRows: { key: ThemeKey; label: string; presets?: string[] }[] = [
    { key: 'accent', label: 'Accent', presets: ['#0e7ad3', '#3b82f6', '#8b5cf6', '#d946ef', '#e5484d', '#f97316', '#e5a50a', '#30a46c', '#12a594', '#6b7280'] },
    { key: 'background', label: 'Background', presets: ['#1e1e1e', '#121212', '#0d1117', '#1a1b26', '#282a36', '#272822', '#002b36', '#ffffff'] },
    { key: 'sidebar', label: 'Sidebar', presets: ['#181818', '#0f0f0f', '#010409', '#16161e', '#21222c', '#1e1f1c', '#00212b', '#f3f3f3'] },
    { key: 'text', label: 'Text', presets: ['#cccccc', '#e6e6e6', '#ffffff', '#c9d1d9', '#a9b1d6', '#f8f8f2', '#839496', '#1f1f1f'] },
  ];
  const customized = $derived(Object.keys(s.colors).length > 0);
  /** The color in use: an unset sidebar follows a custom background (a shade darker). */
  const colorOf = (k: ThemeKey) =>
    s.colors[k] ?? (k === 'sidebar' ? themeVars(s.colors)['--sidebar-bg'] : undefined) ?? THEME_DEFAULTS[k];

  function close() {
    store.settingsOpen = false;
  }

  function quit() {
    void confirmStopShells('Quit Lanterm?', 'Quit', () => window.lanterm.app.quit());
  }

  const u = $derived(updates.status);
  const updateText = $derived.by(() => {
    switch (u.state) {
      case 'unsupported':
        return 'Updates work in the installed app only.';
      case 'idle':
        return 'Not checked yet.';
      case 'checking':
        return 'Checking for updates…';
      case 'none':
        return `Up to date · checked ${new Date(u.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      case 'downloading':
        return `Downloading ${u.version}… ${u.percent}%`;
      case 'ready':
        return `${u.version} is downloaded. It installs the next time Lanterm starts.`;
      case 'error':
        return u.message;
    }
  });

  onMount(() => {
    page.querySelector<HTMLElement>('#font-select')?.focus();
    // Changes apply and save immediately (state is persisted on every change), so there is no Save/Done.
  });
</script>

<!-- An Escape inside a popup (an open dropdown) closes that popup, not the page. -->
<svelte:window
  onkeydown={(e) =>
    e.key === 'Escape' && !store.confirm && !(e.target as Element | null)?.closest?.('[popover]') && close()}
/>

<section class="settings" aria-label="Settings" bind:this={page}>
  <header class="drag">
    <Icon name="gear" />
    <h1>Settings</h1>
    <span class="spacer"></span>
    <button class="icon" {@attach tip('Close settings')} aria-label="Close settings" onclick={close}><Icon name="close" /></button>
  </header>

  <div class="scroll">
    <div class="content">
      <h2>Appearance</h2>
      <div class="card">
        <div class="row">
          <label for="font-select">Font</label>
          <div class="control">
            <Select id="font-select" label="Font" items={fontItems} value={current} onchange={(f) => (s.fontFamily = stackFor(f))}>
              {#snippet row(item)}<span style:font-family={stackFor(item.value)}>{item.label}</span>{/snippet}
            </Select>
          </div>
        </div>
        <div class="row">
          <label for="font-size">Font size</label>
          <NumberInput id="font-size" label="Font size" unit="px" min={8} max={32} value={s.fontSize} onchange={(n) => (s.fontSize = n)} />
        </div>
        <div class="preview" style:font-family={s.fontFamily} style:font-size="{s.fontSize}px">
          <span class="ps">PS C:\projects&gt;</span> git status<br />
          On branch main · 0O 1lI {'{}'} [] =&gt; !=
        </div>
      </div>

      <h2 class="with-action">
        <span>Colors</span>
        {#if customized}<button class="link" onclick={() => (s.colors = {})}>Reset all</button>{/if}
      </h2>
      <div class="card">
        {#each colorRows as r (r.key)}
          <div class="row">
            <label for="color-{r.key}">{r.label}</label>
            <div class="color-control">
              {#if s.colors[r.key]}
                <button class="icon" {@attach tip('Reset to default')} aria-label="Reset {r.label.toLowerCase()} color" onclick={() => delete s.colors[r.key]}
                  ><Icon name="restart" size={16} /></button
                >
              {/if}
              <ColorField id="color-{r.key}" label="{r.label} color" value={colorOf(r.key)} presets={r.presets} onchange={(v) => (s.colors[r.key] = v)} />
            </div>
          </div>
        {/each}
      </div>

      <h2>Terminals</h2>
      <div class="card">
        <div class="row">
          <label for="shell-select">Shell for new projects</label>
          <div class="control">
            <Select
              id="shell-select"
              label="Shell for new projects"
              items={shellItems}
              value={String(defaultShellIndex)}
              onchange={(v) => {
                const o = store.shells[Number(v)];
                if (o) s.defaultShell = $state.snapshot(o.shell);
              }}
            />
          </div>
        </div>
      </div>

      <h2>Startup</h2>
      <div class="card">
        <div class="row">
          <label for="start-with-windows">Start with Windows</label>
          <Switch id="start-with-windows" label="Start with Windows" checked={s.startWithWindows} onchange={(v) => (s.startWithWindows = v)} />
        </div>
      </div>

      <h2>Command line</h2>
      <div class="card">
        <div class="row">
          <div class="stack">
            <label for="cli-path">Make <code>latm</code> available in other terminals</label>
            <span class="note" class:error={!!cliError} role="status"
              >{cliError ||
                'Lanterm panes always have it. This adds it to your Windows PATH for other terminals, WSL and scripts (new terminals only). Run latm help to see what it does.'}</span
            >
          </div>
          <Switch id="cli-path" label="Make latm available in other terminals" checked={!!cliOnPath} onchange={(v) => !cliBusy && setCliOnPath(v)} />
        </div>
        <div class="row">
          <div class="stack">
            <label for="outside-control">Let apps outside Lanterm control panes</label>
            <span class="note"
              >For AI agents running in other apps. They can restart, stop, run commands in and type into your panes, not only read them.
              Any program on this PC can then do the same.</span
            >
          </div>
          <Switch
            id="outside-control"
            label="Let apps outside Lanterm control panes"
            checked={s.outsideControl}
            onchange={(v) => (s.outsideControl = v)}
          />
        </div>
      </div>

      <h2>Updates</h2>
      <div class="card">
        <div class="row">
          <div class="stack">
            <span>Lanterm {updates.version}</span>
            <span class="note" class:error={u.state === 'error'} role="status">{updateText}</span>
          </div>
          {#if u.state === 'ready'}
            <button class="primary" onclick={restartToUpdate}>Restart now</button>
          {:else if u.state !== 'unsupported'}
            <button class="text" disabled={u.state === 'checking' || u.state === 'downloading'} onclick={() => window.lanterm.update.check()}
              >Check for updates</button
            >
          {/if}
        </div>
        <div class="row">
          <label for="auto-update">Download updates automatically</label>
          <Switch id="auto-update" label="Download updates automatically" checked={s.autoUpdate} onchange={(v) => (s.autoUpdate = v)} />
        </div>
      </div>

      <div class="footer">
        <button class="text danger" onclick={quit}>Quit application</button>
      </div>
    </div>
  </div>
</section>

<style>
  .settings {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    background: var(--bg);
    user-select: none;
  }
  header {
    flex: none;
    box-sizing: border-box;
    height: var(--titlebar-h);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 calc(var(--wco-right) + 10px) 0 16px;
    background: var(--header-bg);
    /* Inset line instead of a border: keeps the full 34px for centring, so icons land on whole pixels. */
    box-shadow: inset 0 -1px 0 var(--border);
    color: var(--muted);
  }
  h1 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--fg);
  }
  .spacer {
    flex: 1;
  }
  header .icon {
    width: 26px;
    height: 26px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .content {
    max-width: 640px;
    margin: 0 auto;
    padding: 20px 24px 32px;
  }
  h2 {
    margin: 18px 0 8px 2px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }
  h2:first-child {
    margin-top: 0;
  }
  .card {
    background: var(--header-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 48px;
    padding: 6px 16px;
    box-sizing: border-box;
    color: var(--fg);
  }
  .row + .row {
    border-top: 1px solid var(--border);
  }
  .row label {
    cursor: default;
  }
  .with-action {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }
  .with-action .link {
    all: unset;
    font-size: 12px;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
    color: var(--accent);
    cursor: pointer;
  }
  .with-action .link:hover {
    text-decoration: underline;
  }
  .with-action .link:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: 2px;
  }
  .color-control {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .control {
    width: 260px;
    max-width: 55%;
  }
  .preview {
    border-top: 1px solid var(--border);
    padding: 14px 16px;
    background: var(--bg);
    color: var(--fg);
    font-weight: 400;
    line-height: 1.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ps {
    color: #6fbf73;
  }
  code {
    font-family: Consolas, 'Courier New', monospace;
    font-size: 0.95em;
  }
  .stack {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .note {
    font-size: 12px;
    color: var(--muted);
  }
  .note.error {
    color: #e5484d;
  }
  .footer {
    margin-top: 24px;
    display: flex;
    justify-content: flex-end;
  }
</style>
