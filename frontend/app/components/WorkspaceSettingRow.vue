<script setup lang="ts">
defineProps<{ label: string; icon: string; summary: string; help: string }>()
const helpId = useId()
const expanded = ref(false)
</script>

<template>
  <section class="py-3.5">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div class="flex items-center gap-3">
        <span class="setting-icon hidden size-9 shrink-0 place-items-center bg-accent-tint text-accent-ink @sm:grid">
          <AppIcon :name="icon" />
        </span>
        <div>
          <div class="flex items-center gap-0.5">
            <h2 class="text-sm font-semibold">{{ label }}</h2>
            <button type="button" class="grid size-6 place-items-center text-muted hover:text-accent aria-expanded:text-accent"
              :aria-label="label + '说明'" :aria-expanded="expanded" :aria-controls="helpId" @click="expanded = !expanded">
              <AppIcon name="info" size="4" />
            </button>
          </div>
          <p class="text-xs leading-5 text-muted">{{ summary }}</p>
        </div>
      </div>
      <slot />
    </div>
    <p v-show="expanded" :id="helpId" class="mt-2 bg-bg px-3 py-2 text-xs leading-5 text-muted @sm:ml-12">{{ help }}</p>
  </section>
</template>

<style scoped>
.setting-icon { border-radius: 9px !important; }
</style>
