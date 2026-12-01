<script lang="ts">
  // The Lanterm mark (same drawing as resources/tray.svg) for the sidebar header.
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
  <g transform="translate(16 16) scale(1.15) translate(-16 -16)">
  <g fill="#7a4410">
    <rect x="15" y="3" width="2" height="4" />
    <rect x="15" y="25" width="2" height="4" rx="1" />
    <rect x="10.5" y="6" width="11" height="3" rx="1" />
    <rect x="10.5" y="23" width="11" height="3" rx="1" />
  </g>
  <rect x="5" y="8" width="22" height="16" rx="8" ry="7.5" fill="#ffb33d" />
  <path d="M11.5 13 L15 16 L11.5 19" fill="none" stroke="#7a4410" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="16.5" y="17.5" width="4.5" height="2.5" rx="1" fill="#7a4410" />
  </g>
</svg>
