<script lang="ts">
  // The Lanterm mark (same drawing as resources/tray.svg) for the sidebar header.
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
  <rect x="1" y="1" width="30" height="30" rx="7" fill="#1b1e25" stroke="#fff" stroke-opacity=".12" />
  <g fill="#f5b72a">
    <rect x="15" y="3" width="2" height="4" />
    <rect x="15" y="25" width="2" height="4" rx="1" />
    <rect x="10.5" y="6" width="11" height="3" rx="1" />
    <rect x="10.5" y="23" width="11" height="3" rx="1" />
  </g>
  <rect x="5" y="8" width="22" height="16" rx="8" ry="7.5" fill="#e33a2c" />
  <path d="M11.5 13 L15 16 L11.5 19" fill="none" stroke="#fff1d0" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="16.5" y="17.5" width="4.5" height="2.5" rx="1" fill="#fff1d0" />
</svg>
