<script setup lang="ts">
const props = defineProps<{ items: string[], open: boolean, activeIndex: number, query: string }>()
const emit = defineEmits<{ select: [value: string], highlight: [index: number] }>()

function parts(item: string) {
  const query = props.query.trim()
  if (!query) return [{ text: item, matched: false }]
  const index = item.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) return [{ text: item, matched: false }]
  return [
    { text: item.slice(0, index), matched: false },
    { text: item.slice(index, index + query.length), matched: true },
    { text: item.slice(index + query.length), matched: false },
  ].filter(part => part.text)
}
</script>

<template>
  <div v-if="open && items.length"
    class="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden border border-accent bg-white shadow-xl">
    <ul id="catalog-suggestions" role="listbox" aria-label="商品推荐词" class="max-h-60 overflow-auto overscroll-contain py-1 text-left">
      <li v-for="(item, index) in items" :key="item" role="option" :aria-selected="index === activeIndex"
        class="border-b border-neutral-100 last:border-b-0">
        <button type="button" class="block w-full px-3 py-2 text-left text-sm"
          :class="index === activeIndex ? 'bg-cream text-accent-ink' : 'text-ink hover:bg-cream'"
          @mousedown.prevent @click.stop="emit('select', item)" @mouseenter="emit('highlight', index)">
          <span v-for="(part, partIndex) in parts(item)" :key="partIndex"
            :class="part.matched ? 'font-semibold text-accent-ink' : ''">{{ part.text }}</span>
        </button>
      </li>
    </ul>
    <p class="border-t border-neutral-100 px-3 py-1.5 text-[11px] text-muted">↑↓ 选择 · Enter 搜索</p>
  </div>
</template>
