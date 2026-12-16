<script setup lang="ts">
import type { SpaceReviewFacilitySummary } from '~/utils/spaceReviewFacilities'

const props = defineProps<{
  items: SpaceReviewFacilitySummary[]
  busyZoneId: string | null
  uncertainZoneIds: string[]
  errors: Record<string, string>
}>()
const emit = defineEmits<{
  close: []
  revert: [zoneId: string]
  clear: [zoneId: string]
}>()
const dialog = ref<HTMLElement | null>(null)
const previousFocus = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => previousFocus?.focus())
function close() {
  if (!props.busyZoneId) emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" data-testid="review-facility-dialog">
      <section ref="dialog" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="review-facility-title"
        class="flex max-h-[70vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl outline-none" @keydown.esc.stop.prevent="close">
        <header class="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="review-facility-title" class="text-lg font-bold text-[#403a33]">复核前处理空间设施</h2>
            <p class="mt-1 text-xs leading-relaxed text-muted">以下空间已修改且仍有设施。可撤回到最近已确认状态，或清空该空间全部设施后继续复核。</p>
          </div>
          <button type="button" aria-label="关闭设施处理窗口" class="p-1 text-xl leading-none text-muted" :disabled="!!busyZoneId" @click="close">×</button>
        </header>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" data-testid="review-facility-list">
          <article v-for="item in items" :key="item.zone.id" class="border border-line bg-[#faf9f7] p-4 first:rounded-t-xl last:rounded-b-xl [&+&]:border-t-0" :data-review-facility-zone="item.zone.id">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <h3 class="break-words text-sm font-semibold text-[#403a33]">{{ item.zone.name }}</h3>
              </div>
              <div class="flex flex-none gap-2">
                <button type="button" class="border border-line bg-white px-3 py-1.5 text-xs text-[#655d54] disabled:opacity-45"
                  :disabled="!!busyZoneId || uncertainZoneIds.includes(item.zone.id) || !item.canRevert" :title="uncertainZoneIds.includes(item.zone.id) ? '上次清空结果尚未确认，请刷新页面核对' : item.canRevert ? '恢复该空间到最近一次已确认状态' : '没有可恢复的最近确认快照'"
                  :data-testid="'review-facility-revert-' + item.zone.id" @click="emit('revert', item.zone.id)">{{ busyZoneId === item.zone.id ? '处理中…' : '撤回' }}</button>
                <button type="button" class="bg-accent px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-45"
                  :disabled="!!busyZoneId || uncertainZoneIds.includes(item.zone.id)" title="清空该空间家具、门窗、禁放区、泡泡区、通道、设施标注、附属内容和购物车商品"
                  :data-testid="'review-facility-clear-' + item.zone.id" @click="emit('clear', item.zone.id)">{{ busyZoneId === item.zone.id ? '清空中…' : uncertainZoneIds.includes(item.zone.id) ? '请先刷新' : '清空' }}</button>
              </div>
            </div>
            <ul class="mt-3 flex flex-wrap gap-1.5" aria-label="空间设施明细">
              <li v-for="group in item.groups" :key="group.key" class="rounded border border-[#e4ded4] bg-white px-2 py-1 text-[11px] text-muted">{{ group.label }} {{ group.count }}</li>
            </ul>
            <p v-if="errors[item.zone.id]" role="alert" class="mt-3 text-xs leading-relaxed text-red-600">{{ errors[item.zone.id] }}</p>
          </article>
          <p v-if="!items.length" class="py-8 text-center text-xs text-muted">设施已处理完成，正在继续复核…</p>
        </div>
        <footer class="shrink-0 border-t border-line px-5 py-3 text-[11px] leading-relaxed text-muted">撤回只影响当前空间；清空会同时删除该空间购物车中的全部商品且不能通过画布撤销恢复。</footer>
      </section>
    </div>
  </Teleport>
</template>
