<script setup lang="ts">
const props = defineProps<{
  collapsed: boolean
  label: string
  hasActions?: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()
const actionText = computed(() => `${props.collapsed ? '展开' : '收起'}${props.label}`)
</script>

<template>
  <span class="sidebar-collapse-control">
    <span v-if="hasActions && !collapsed" class="sidebar-collapse-sep" aria-hidden="true"></span>
    <button
      type="button"
      class="sidebar-collapse-btn"
      :aria-expanded="!collapsed"
      :aria-label="actionText"
      :title="actionText"
      @click="emit('toggle')"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path v-if="collapsed" d="M5.6 7.6L10 12l4.4-4.4" />
        <path v-else d="M5.6 12.4L10 8l4.4 4.4" />
      </svg>
    </button>
  </span>
</template>

<style scoped>
.sidebar-collapse-control { display: inline-flex; flex: none; align-items: center; gap: 8px; }
.sidebar-collapse-sep { width: 1px; height: 14px; flex: none; background: rgba(255, 255, 255, .30); }
.sidebar-collapse-btn { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px !important; background: transparent; color: #fff; cursor: pointer; }
.sidebar-collapse-btn svg { width: 16px; height: 16px; stroke: currentColor; fill: none; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
.sidebar-collapse-btn:hover,
.sidebar-collapse-btn:focus-visible { background: rgba(255, 255, 255, .18); }
.sidebar-collapse-btn:focus-visible { outline: 2px solid rgba(255, 255, 255, .9); outline-offset: 1px; }
.sidebar-collapse-btn:disabled { opacity: .45; cursor: not-allowed; }
</style>
