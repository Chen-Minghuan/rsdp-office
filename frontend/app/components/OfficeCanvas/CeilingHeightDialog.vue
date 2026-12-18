<script setup lang="ts">
import type { ZoneObject } from '~/types/office'

const props = defineProps<{
  open: boolean
  zone: ZoneObject | null
}>()

const emit = defineEmits<{
  close: []
}>()

const store = useOfficeStore()
const { notify } = useNotify()
const draftMm = ref<number>(2800)

watch(() => props.open, (visible) => {
  if (!visible) return
  draftMm.value = props.zone?.ceilingHeightMm && props.zone.ceilingHeightMm > 0
    ? Math.round(props.zone.ceilingHeightMm)
    : 2800
})

function save() {
  const zone = props.zone && store.zones.find(item => item.id === props.zone?.id)
  if (!zone || !store.canEditCurrentFloor || store.canvasCartBusy) return
  if (zone.locked || store.annotationsLockedForZone(zone.id)) {
    notify({ message: '已锁定，请先解锁后再修改层高', type: 'warning', scopeId: 'canvas-annotation' })
    return
  }
  const value = Math.round(Number(draftMm.value))
  if (!Number.isFinite(value) || value < 1000 || value > 20000) {
    notify({ message: '请输入 1000–20000 mm 之间的有效层高', type: 'warning', scopeId: 'canvas-annotation' })
    return
  }
  store.updateObject(zone.id, { ceilingHeightMm: value })
  notify({ message: `已设置「${zone.name}」层高 ${value} mm`, type: 'success', scopeId: 'canvas-annotation' })
  emit('close')
}
</script>

<template>
  <div v-if="open && zone" class="fixed inset-0 z-50 grid place-items-center bg-black/25 p-4" role="presentation" @click.self="emit('close')" @keydown.esc.window="emit('close')">
    <form class="w-72 rounded-md border border-line bg-white p-4 shadow-lg" role="dialog" aria-modal="true" aria-labelledby="ceiling-height-title" data-testid="ceiling-height-dialog" @submit.prevent="save">
      <div class="flex items-center justify-between">
        <h3 id="ceiling-height-title" class="text-sm font-semibold text-[#262626]">层高设置 · {{ zone.name }}</h3>
        <button type="button" class="text-sm text-muted hover:text-[#262626]" aria-label="关闭层高设置" @click="emit('close')">×</button>
      </div>
      <label class="mt-3 flex items-center gap-2 text-xs text-[#5f5b56]">
        <span class="flex-none">层高</span>
        <input v-model.number="draftMm" type="number" min="1000" max="20000" step="50" aria-label="房间层高（毫米）" data-testid="ceiling-height-input" class="w-full rounded border border-line bg-white px-2.5 py-1.5 text-sm text-[#262626]" autofocus>
        <span class="flex-none text-muted">mm</span>
      </label>
      <div class="mt-4 flex justify-end gap-2">
        <button type="button" class="rounded border border-line bg-white px-3 py-1.5 text-xs text-[#5f5b56] hover:bg-bg" @click="emit('close')">取消</button>
        <button type="submit" class="rounded bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90" data-testid="ceiling-height-save">保存</button>
      </div>
    </form>
  </div>
</template>
