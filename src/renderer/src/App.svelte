<script lang="ts">
  import TerminalPane from './TerminalPane.svelte';
  import type { ShellKind } from '@shared/types';

  // M1: a single PowerShell pane. Projects / splits / persistence come in M2–M3.
  const shell: ShellKind = { type: 'powershell', exe: 'pwsh' };
</script>

<main>
  <TerminalPane paneId="pane-1" {shell} cwd="" />
</main>

<style>
  main {
    height: 100%;
  }
</style>
