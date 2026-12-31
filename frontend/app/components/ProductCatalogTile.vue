<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'

const props = defineProps<{
  name: string
  imageUrl?: string | null
  to: RouteLocationRaw
  level?: string | null
}>()

const levelChips = computed(() => {
  const level = props.level?.trim()
  return level ? [level] : []
})
</script>

<template>
  <li class="catalog-card group relative flex min-w-0 flex-col border border-neutral-300 bg-white">
    <NuxtLink :to="to"
      class="flex h-full min-w-0 flex-col outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      :aria-label="`查看${name}详情`">
      <div class="relative aspect-square border-b border-neutral-100 bg-white">
        <ProductImagePreview v-if="imageUrl" :src="imageUrl" alt="" size="small" />
        <div v-else class="grid h-full place-items-center px-3 text-center text-xs text-neutral-500">暂无商品图片</div>
      </div>
      <div class="flex flex-1 flex-col gap-1 px-2.5 py-2">
        <span class="line-clamp-2 wrap-break-word text-sm font-semibold leading-5 group-hover:text-accent-ink" :title="name">{{ name }}</span>
        <div v-if="levelChips.length" class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] leading-4 text-neutral-500">
          <span v-for="chip in levelChips" :key="chip" :title="`${chip}级`">{{ chip }}</span>
        </div>
        <slot name="metadata" />
      </div>
    </NuxtLink>
    <slot />
  </li>
</template>

<style scoped>
.catalog-card:hover,
.catalog-card:focus-within { border-color: var(--color-accent); }
</style>
