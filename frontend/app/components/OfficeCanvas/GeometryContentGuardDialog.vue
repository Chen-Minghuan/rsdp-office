<script setup lang="ts">
import type { GeometryGuardDecision, GeometryGuardRow, GeometryGuardVariant } from '~/utils/spatial/zoneContent'
import type { SpatialObstacleKind } from '~/types/spatial'

const props = withDefaults(defineProps<{
  title: string
  description: string
  rows: GeometryGuardRow[]
  confirmLabel?: string
  variant?: GeometryGuardVariant
}>(), {
  confirmLabel: '清空',
  variant: 'per-row',
})

const emit = defineEmits<{
  resolve: [decisions: Record<string, GeometryGuardDecision>]
  cancel: []
}>()

const decisions = ref<Record<string, GeometryGuardDecision>>({})
const dialog = ref<HTMLDialogElement | null>(null)

const OBSTACLE_LABELS: Array<[SpatialObstacleKind, string]> = [
  ['DOOR_OPENING', '门洞'],
  ['DOOR_CLEARANCE', '门洞净空'],
  ['WINDOW', '窗'],
  ['NO_PLACEMENT', '禁放区'],
  ['COLUMN', '柱'],
  ['SHAFT', '井道'],
  ['OTHER', '其他障碍'],
]

function contentParts(content: GeometryGuardRow['content']): string[] {
  const parts: string[] = []
  if (content.furniture) parts.push(`家具 ${content.furniture} 件`)
  if (content.selectedProducts) parts.push(`已选商品 ${content.selectedProducts} 件`)
  for (const [kind, label] of OBSTACLE_LABELS) {
    const count = content.obstacleKinds[kind] || 0
    if (count) parts.push(`${label} ${count}`)
  }
  if (content.layoutRegions) parts.push(`泡泡区 ${content.layoutRegions}`)
  if (content.channels) parts.push(`通道 ${content.channels}`)
  if (content.legacyExclusions) parts.push(`旧禁放区 ${content.legacyExclusions}`)
  if (content.facilities) parts.push(`设施 ${content.facilities}`)
  if (content.cartLines) parts.push(`购物车 ${content.cartLines} 行`)
  return parts
}

function decide(zoneId: string, decision: GeometryGuardDecision) {
  if (decisions.value[zoneId]) return
  const next = { ...decisions.value, [zoneId]: decision }
  decisions.value = next
  if (props.rows.every(row => next[row.zoneId])) emit('resolve', next)
}

function decideAll(decision: GeometryGuardDecision) {
  const next: Record<string, GeometryGuardDecision> = {}
  for (const row of props.rows) next[row.zoneId] = decision
  emit('resolve', next)
}

function cancel() {
  emit('cancel')
}

function cycleFocus(event: KeyboardEvent) {
  if (event.key !== 'Tab') return
  const buttons = dialog.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
  if (!buttons?.length) return
  const first = buttons[0]!, last = buttons[buttons.length - 1]!
  if (document.activeElement !== (event.shiftKey ? first : last)) return
  event.preventDefault()
  const next = event.shiftKey ? last : first
  next.focus()
}

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" class="geometry-guard-backdrop" aria-labelledby="geometry-guard-title"
    @click.self="cancel" @cancel.prevent="cancel" @keydown.stop="cycleFocus">
    <div class="geometry-guard-dialog" data-testid="geometry-guard-dialog">
      <div class="geometry-guard-head">
        <div>
          <h3 id="geometry-guard-title">{{ title }}</h3>
          <p v-if="description" class="geometry-guard-desc">{{ description }}</p>
        </div>
        <button type="button" class="geometry-guard-close" aria-label="取消本次操作" title="取消本次操作" data-testid="geometry-guard-close" autofocus @click="cancel">×</button>
      </div>
      <div class="geometry-guard-list">
        <div v-for="row in rows" :key="row.zoneId" class="geometry-guard-row" data-testid="geometry-guard-row" :data-zone-id="row.zoneId">
          <div class="geometry-guard-row-main">
            <div class="geometry-guard-row-title">
              <strong>{{ row.zoneName }}</strong>
              <span v-if="variant === 'per-row' && decisions[row.zoneId]" class="geometry-guard-status" :data-decision="decisions[row.zoneId]">
                {{ decisions[row.zoneId] === 'undo' ? '已撤销' : '已清空' }}
              </span>
            </div>
            <p v-if="row.note" class="geometry-guard-note">{{ row.note }}</p>
            <div class="geometry-guard-chips" :data-testid="'geometry-guard-content-' + row.zoneId">
              <span v-for="part in contentParts(row.content)" :key="part">{{ part }}</span>
            </div>
          </div>
          <div v-if="variant === 'per-row'" class="geometry-guard-row-actions">
            <button
              type="button"
              class="geometry-guard-undo"
              :disabled="!!decisions[row.zoneId]"
              :data-testid="'geometry-guard-undo-' + row.zoneId"
              :title="'撤销该空间本次操作，保留空间内对象'"
              @click="decide(row.zoneId, 'undo')"
            >撤销</button>
            <button
              type="button"
              class="geometry-guard-clear"
              :disabled="!!decisions[row.zoneId]"
              :data-testid="'geometry-guard-clear-' + row.zoneId"
              :title="'应用本次修改并清空该空间内的结构类对象'"
              @click="decide(row.zoneId, 'clear')"
            >{{ confirmLabel }}</button>
          </div>
        </div>
      </div>
      <div class="geometry-guard-foot">
        <div v-if="variant === 'merge'" class="geometry-guard-merge-actions">
          <button type="button" class="geometry-guard-undo" data-testid="geometry-guard-merge-undo" @click="decideAll('undo')">撤销</button>
          <button type="button" class="geometry-guard-clear" data-testid="geometry-guard-merge-clear" @click="decideAll('clear')">{{ confirmLabel }}</button>
        </div>
        <div v-else-if="variant === 'confirm'" class="geometry-guard-merge-actions">
          <button type="button" class="geometry-guard-undo" data-testid="geometry-guard-confirm-cancel" @click="cancel">取消</button>
          <button type="button" class="geometry-guard-clear" data-testid="geometry-guard-confirm-clear" @click="decideAll('clear')">{{ confirmLabel }}</button>
        </div>
        <button v-else type="button" class="geometry-guard-cancel" data-testid="geometry-guard-cancel" @click="cancel">取消本次操作</button>
      </div>
    </div>
  </dialog>
</template>
