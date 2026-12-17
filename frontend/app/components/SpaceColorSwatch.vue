<script setup lang="ts">
const props = withDefaults(defineProps<{
  color: string
  strokeColor?: string
  size?: number
}>(), { size: 9 })

const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  backgroundColor: props.color,
  borderColor: props.strokeColor || props.color,
}))
</script>

<template>
  <i class="space-color-swatch" :style="style" data-testid="sidebar-space-dot" aria-hidden="true"></i>
</template>

<style scoped>
.space-color-swatch { display: inline-block; flex: none; border: 1px solid; border-radius: 2px; }
</style>
