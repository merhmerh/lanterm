<script lang="ts">
  // The myterm mark (same drawing as resources/tray.svg) for the sidebar header.
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
  <defs>
    <linearGradient id="appmark-tile" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2b303b" />
      <stop offset="1" stop-color="#15171c" />
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="30" height="30" rx="7" fill="url(#appmark-tile)" stroke="#fff" stroke-opacity=".12" />
  <path d="M8.5 10.5 L14 16 L8.5 21.5" fill="none" stroke="#4fb3ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
  <rect x="16" y="19.5" width="8" height="3" rx="1" fill="#e9edf3" />
</svg>
