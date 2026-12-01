<script lang="ts">
  // The Lanterm mark (same drawing as resources/tray.svg) for the sidebar header.
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
  <defs>
    <linearGradient id="appmark-tile" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#262a35" />
      <stop offset="1" stop-color="#121419" />
    </linearGradient>
    <linearGradient id="appmark-glass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffd27a" />
      <stop offset="1" stop-color="#f59a32" />
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="30" height="30" rx="7" fill="url(#appmark-tile)" stroke="#fff" stroke-opacity=".12" />
  <path d="M14 7 A2 2 0 0 1 18 7" fill="none" stroke="#8a93a6" stroke-width="2" />
  <path d="M12 7 H20 L23 10 H9 Z" fill="#8a93a6" />
  <rect x="9" y="11" width="14" height="13" rx="2" fill="url(#appmark-glass)" />
  <path d="M12 14.5 L15 17.5 L12 20.5" fill="none" stroke="#3a1d06" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="16" y="19" width="4" height="2" fill="#3a1d06" />
  <rect x="10" y="25" width="12" height="2" rx="1" fill="#8a93a6" />
</svg>
