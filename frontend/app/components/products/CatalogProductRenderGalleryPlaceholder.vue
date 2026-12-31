<script setup lang="ts">
import { sameOriginAssetUrl } from '~/utils/apiBase'

export interface RenderGalleryPreviewItem {
  id: string
  swatchName: string
  swatchColor: string
}

const props = withDefaults(defineProps<{
  name?: string | null
  heroImageUrl?: string | null
  extraRenders?: RenderGalleryPreviewItem[]
}>(), { heroImageUrl: null, extraRenders: () => [] })

const defaultCards: RenderGalleryPreviewItem[] = [
  { id: 'preset-ivory', swatchName: '米白棉麻', swatchColor: '#e8e4dc' },
  { id: 'preset-walnut', swatchName: '胡桃棕麻', swatchColor: '#8b6f55' },
]

const cards = computed(() => [...defaultCards, ...props.extraRenders])
const starredIds = ref<Set<string>>(new Set(['preset-ivory']))

function toggleStar(id: string) {
  const next = new Set(starredIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  starredIds.value = next
}
</script>

<template>
  <section class="mt-7 border-t border-line pt-6" aria-labelledby="catalog-product-renders" data-testid="catalog-render-gallery">
    <div class="flex items-center gap-2">
      <span class="h-4 w-1 shrink-0 bg-accent" aria-hidden="true" />
      <h2 id="catalog-product-renders" class="text-sm font-bold text-ink">产品渲染图库</h2>
      <span class="text-xs text-muted tabular-nums" data-testid="catalog-render-count">{{ cards.length }} 张</span>
    </div>

    <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      <article
        v-for="card in cards"
        :key="card.id"
        class="group relative flex flex-col border border-line/80 bg-[#f7f7f9] p-3"
      >
        <div class="flex items-center justify-end gap-1.5">
          <span
            class="size-3.5 shrink-0 border border-black/15"
            :style="{ backgroundColor: card.swatchColor }"
            :title="card.swatchName"
          />
          <button
            type="button"
            class="grid size-5 place-items-center text-sm leading-none transition"
            :class="starredIds.has(card.id) ? 'text-amber-500' : 'text-muted/50 hover:text-amber-400'"
            :aria-label="starredIds.has(card.id) ? `取消收藏渲染图 ${card.swatchName}` : `收藏渲染图 ${card.swatchName}`"
            :aria-pressed="starredIds.has(card.id)"
            @click="toggleStar(card.id)"
          >
            {{ starredIds.has(card.id) ? '★' : '☆' }}
          </button>
        </div>

        <div class="relative mt-2 grid aspect-[4/3] place-items-center overflow-hidden bg-white/70">
          <img
            v-if="heroImageUrl"
            :src="sameOriginAssetUrl(heroImageUrl)"
            :alt="`${name || '商品'} ${card.swatchName} 渲染预览`"
            class="h-full w-full object-contain p-2 transition duration-200 group-hover:scale-[1.02]"
            loading="lazy"
          >
          <AppIcon v-else name="photo" size="7" class="text-muted/40" aria-hidden="true" />
          <span
            class="pointer-events-none absolute inset-0 opacity-[0.14] mix-blend-multiply"
            :style="{ backgroundColor: card.swatchColor }"
            aria-hidden="true"
          />
        </div>

        <p class="mt-2 truncate text-[11px] text-muted">{{ card.swatchName }}</p>
      </article>
    </div>
  </section>
</template>
