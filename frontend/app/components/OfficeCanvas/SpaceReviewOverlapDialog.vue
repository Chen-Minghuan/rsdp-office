<script setup lang="ts">
import type { ZoneOverlapPair } from '~/utils/spatial/review'

const props = defineProps<{
  pairs: ZoneOverlapPair[]
}>()
const emit = defineEmits<{
  close: []
  locate: [payload: { zoneId: string; otherId: string }]
}>()
const dialog = ref<HTMLElement | null>(null)
const previousFocus = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => previousFocus?.focus())
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" data-testid="review-overlap-dialog">
      <section ref="dialog" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="review-overlap-title"
        class="flex max-h-[70vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl outline-none" @keydown.esc.stop.prevent="emit('close')">
        <header class="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="review-overlap-title" class="text-lg font-bold text-[#403a33]">定位空间重叠</h2>
            <p class="mt-1 text-xs text-muted">空间重叠不影响各自家具摆放；可定位双方轮廓就近调整，或直接关闭后继续。</p>
          </div>
          <button type="button" aria-label="关闭空间重叠提示" class="p-1 text-xl leading-none text-muted" @click="emit('close')">×</button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" data-testid="review-overlap-list">
          <article v-for="pair in props.pairs" :key="pair.first.id + '-' + pair.second.id" class="border border-line bg-[#faf9f7] p-4 first:rounded-t-xl last:rounded-b-xl [&+&]:border-t-0"
            :data-review-overlap-pair="pair.first.id + ',' + pair.second.id">
            <p class="text-sm text-[#403a33]">
              <strong class="break-words">{{ pair.first.name }}</strong>
              <span class="mx-1.5 text-muted">与</span>
              <strong class="break-words">{{ pair.second.name }}</strong>
              <span class="ml-1 text-muted">边界重叠</span>
            </p>
            <div class="mt-3 flex flex-wrap gap-2">
              <button type="button" class="border border-line bg-white px-3 py-1.5 text-xs text-[#655d54]"
                :data-testid="'review-overlap-locate-' + pair.first.id" @click="emit('locate', { zoneId: pair.first.id, otherId: pair.second.id })">定位「{{ pair.first.name }}」</button>
              <button type="button" class="border border-line bg-white px-3 py-1.5 text-xs text-[#655d54]"
                :data-testid="'review-overlap-locate-' + pair.second.id" @click="emit('locate', { zoneId: pair.second.id, otherId: pair.first.id })">定位「{{ pair.second.name }}」</button>
            </div>
          </article>
        </div>
      </section>
    </div>
  </Teleport>
</template>
