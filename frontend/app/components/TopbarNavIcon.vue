<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <svg class="topbar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-if="name === 'products'">
      <path d="M5 11V8.5A2.5 2.5 0 0 1 7.5 6h9A2.5 2.5 0 0 1 19 8.5V11" />
      <path d="M4 11a2 2 0 0 1 2 2v2h12v-2a2 2 0 0 1 4 0v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z" />
      <path d="M5.5 18v1.5M18.5 18v1.5" />
      <path d="M7 11h10" />
    </template>
    <template v-else-if="name === 'workbench'">
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
    </template>
    <template v-else-if="name === 'space'">
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6 10.5V19a1 1 0 0 0 1 1h3v-5.5h4V20h3a1 1 0 0 0 1-1v-8.5" />
    </template>
    <template v-else-if="name === 'productCanvas'">
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M9 10h6M9 14h4" />
    </template>
    <template v-else-if="name === 'proposalBook'">
      <rect x="4" y="4" width="16" height="16" rx="2.2" />
      <path d="M10 8.6 15.6 12 10 15.4Z" />
    </template>
    <template v-else-if="name === 'proposal'">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 8.5 12 12.3l3.5-3.8M12 12.3V17M9.2 12.9h5.6M9.2 15h5.6" />
    </template>
  </svg>
</template>

<style scoped>
.topbar-nav-icon { width: 20px; height: 20px; flex: none; }
@media (min-width: 640px) {
  .topbar-nav-icon { width: 22px; height: 22px; }
}
</style>
