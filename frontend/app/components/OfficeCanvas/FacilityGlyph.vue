<script setup lang="ts">
import type { SpatialFacilityKind } from '~/types/spatial'

withDefaults(defineProps<{
  kind: SpatialFacilityKind
  subKind?: 'floor' | 'wall'
  x?: number
  y?: number
  size?: number
  color?: string
  transform?: string
}>(), {
  subKind: undefined,
  x: 0,
  y: 0,
  size: 18,
  color: 'currentColor',
  transform: undefined,
})
</script>

<template>
  <svg
    :x="x"
    :y="y"
    :width="size"
    :height="size"
    :transform="transform"
    viewBox="0 0 24 24"
    fill="none"
    :stroke="color"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="pointer-events-none"
    aria-hidden="true"
  >
    <template v-if="kind === 'FIRE_FACILITY'">
      <rect x="7" y="7" width="6" height="13" rx="2" />
      <path d="M10 7V4M8 4h4M13 6l5 12h-3" />
    </template>
    <template v-else-if="kind === 'POWER_OUTLET' && subKind === 'wall'">
      <rect x="6" y="7" width="12" height="12" rx="2" />
      <path d="M9 7V4M15 7V4M10 12v2M14 12v2" />
    </template>
    <template v-else-if="kind === 'POWER_OUTLET'">
      <path d="M5 12a7 7 0 0 1 14 0v5H5v-5Z" />
      <path d="M10 10.5v1.5M14 10.5v1.5M12 13.5v1.5" />
    </template>
    <template v-else-if="kind === 'DATA_OUTLET'">
      <rect x="4.5" y="5.5" width="15" height="13" rx="2" />
      <path d="M8.5 10h7v4.5h-2v1.5h-3v-1.5h-2V10Z" />
    </template>
    <template v-else-if="kind === 'LIGHTING_POINT'">
      <path d="M9 18h6M10 21h4M8.5 14a5 5 0 1 1 7 0c-.8.7-1.2 1.5-1.3 2.5h-4.4c-.1-1-.5-1.8-1.3-2.5Z" />
    </template>
    <template v-else-if="kind === 'ELECTRICAL_BOX'">
      <rect x="3.5" y="7" width="17" height="10" rx="2" />
      <path d="M7.5 12h4M15.5 12h1" />
    </template>
    <template v-else-if="kind === 'PLUMBING'">
      <path d="M12 4s6 6.8 6 10.8a6 6 0 1 1-12 0C6 10.8 12 4 12 4Z" />
      <path d="M9.5 15.5a3 3 0 0 0 3 2.3" />
    </template>
    <template v-else-if="kind === 'ACCESS_PANEL'">
      <path d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4" />
      <circle cx="16.5" cy="16.5" r="1.5" />
    </template>
  </svg>
</template>
