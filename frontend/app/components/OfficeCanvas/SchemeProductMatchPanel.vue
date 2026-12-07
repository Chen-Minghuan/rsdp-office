<script setup lang="ts">
import type { SchemeProductMatch, SchemeProductTarget } from '~/types/productScheme'
import { groupSchemeTargets } from '~/utils/productTargetGroups'

const props = defineProps<{ match: SchemeProductMatch; busy: boolean; error?: string }>()
const emit = defineEmits<{
  select: [ids: string[]]
  clearTarget: []
  variant: [variantId: string]
  cancel: []
  confirm: []
}>()
const variantSelect = ref<HTMLSelectElement | null>(null)
const showSimilar = ref(false)
const selectedTargets = computed(() => props.match.preview.targets.filter(item => props.match.selectedIds.includes(item.moduleId)))
const selectedGroups = computed(() => groupSchemeTargets(selectedTargets.value))
const selected = computed(() => props.match.selectedIds.length > 0)
const sameGroup = computed(() => {
  if (!selected.value) return true
  const keys = new Set(selectedTargets.value.map(item => item.groupKey).filter(Boolean))
  return keys.size <= 1
})
const compatible = computed(() => selected.value && sameGroup.value && selectedTargets.value.length === props.match.selectedIds.length
  && selectedTargets.value.every(item => item.compatible))
const selectionReason = computed(() => sameGroup.value
  ? selectedTargets.value.map(item => item.reason).filter(Boolean)[0] || '目标家具已变化，请重新选择'
  : '所选家具不属于同一组，无法整体应用，请重新选择')
const matches = computed(() => props.match.preview.targets.filter(item => item.compatible && item.waiting))
const matchGroups = computed(() => groupSchemeTargets(matches.value))
const replacement = computed(() => compatible.value && selectedTargets.value.every(item => !item.waiting))
const selectedLabel = computed(() => selectedTargets.value.length > 1
  ? `${selectedTargets.value[0]!.moduleLabel} × ${selectedTargets.value.length}`
  : selectedTargets.value[0]?.moduleLabel || '未选择')
const selectedTarget = computed(() => selectedTargets.value[0] || null)
const similarVariants = computed(() => props.match.variants.filter(item => item.variantId !== props.match.variantId))

watch(() => [props.match.rspuId, props.match.variantId], () => { showSimilar.value = false })
function dimensions(width: number | null, depth: number | null) {
  return width && depth ? `${Math.round(width).toLocaleString()} × ${Math.round(depth).toLocaleString()} mm` : '尺寸待补充'
}
function range(target: SchemeProductTarget) {
  return `宽 ${Math.round(target.minWidthMm || 0).toLocaleString()}～${Math.round(target.maxWidthMm || 0).toLocaleString()} mm；深 ${Math.round(target.minDepthMm || 0).toLocaleString()}～${Math.round(target.maxDepthMm || 0).toLocaleString()} mm`
}
function targetSummary(target: SchemeProductTarget) {
  return `${dimensions(target.widthMm, target.depthMm)} · 推荐宽 ${Math.round(target.minWidthMm || 0).toLocaleString()}～${Math.round(target.maxWidthMm || 0).toLocaleString()} mm`
}
function groupSummary(group: { targets: SchemeProductTarget[] }) {
  const first = group.targets[0]!
  return `${targetSummary(first)}${group.targets.length > 1 ? ` · 共 ${group.targets.length} 个位置` : ''}`
}
function selectGroup(group: { targets: SchemeProductTarget[] }) {
  emit('select', group.targets.map(item => item.moduleId))
}
function focusVariants() { variantSelect.value?.focus() }
</script>

<template>
  <section class="match-panel" data-testid="scheme-product-match-panel" aria-label="商品应用匹配">
    <div class="match-product">
      <ProductImagePreview v-if="match.imageUrl" :src="match.imageUrl" alt="" size="small" class="match-product-image" />
      <div v-else class="match-product-placeholder"><AppIcon name="cube" size="6" /></div>
      <div><h2>{{ match.productName }}</h2><p>单件商品 · 仅更新商品绑定</p></div>
    </div>
    <label class="variant-field">商品规格
      <select ref="variantSelect" aria-label="选择应用规格" :value="match.variantId" :disabled="busy"
        @change="emit('variant', ($event.target as HTMLSelectElement).value)">
        <option v-for="variant in match.variants" :key="variant.variantId" :value="variant.variantId">{{ variant.displayName || variant.variantId }}</option>
      </select>
    </label>

    <div v-if="compatible" class="match-status success">
      <AppIcon name="check" size="4" /><div><strong>尺寸在可应用范围内</strong><p>当前商品可以应用，不需要与图纸家具尺寸完全一致。</p></div>
    </div>
    <div v-else-if="selected" class="match-status warning">
      <span class="status-mark">!</span><div><strong>当前家具无法应用此规格</strong><p>{{ selectionReason }}</p></div>
    </div>
    <div v-else class="match-status" :class="matches.length ? 'success' : 'warning'">
      <AppIcon v-if="matches.length" name="check" size="4" /><span v-else class="status-mark">!</span>
      <div><strong>{{ matches.length ? `找到 ${matches.length} 个匹配家具位置` : '当前房间没有可应用家具' }}</strong><p>{{ matches.length ? '点击画布或下方绿色高亮家具，确认应用目标。' : '可换用其他规格，或返回选择其他商品。' }}</p></div>
    </div>

    <div class="dimension-card">
      <div><span>商品尺寸</span><strong>{{ dimensions(match.preview.productWidthMm, match.preview.productDepthMm) }}</strong></div>
      <template v-if="selectedTarget">
        <div><span>当前家具</span><strong>{{ selectedLabel }} · {{ dimensions(selectedTarget.widthMm, selectedTarget.depthMm) }}</strong></div>
        <div><span>推荐品类</span><strong>{{ selectedTarget.targetCategory || '未识别' }}</strong></div>
        <div v-if="!compatible"><span>可应用范围</span><strong class="range">{{ range(selectedTarget) }}</strong></div>
      </template>
      <div v-else><span>尺寸规则</span><strong class="range">按各家具的款式推荐浮动范围判断</strong></div>
    </div>

    <template v-if="compatible">
      <h3>应用目标</h3>
      <div class="target-list">
        <button v-for="group in selectedGroups" :key="group.key" type="button" class="target-option selected" @click="selectGroup(group)">
          <span class="target-number">{{ group.targets.length }}</span>
          <span><strong>{{ group.label }}</strong><small>{{ groupSummary(group) }}</small><small v-if="group.targets.length > 1" class="group-note">同尺寸家具合并为一个目标</small></span>
          <b>已选择{{ group.targets.length > 1 ? ` ×${group.targets.length}` : '' }}</b>
        </button>
      </div>
    </template>
    <template v-else-if="!selected && matches.length">
      <h3>可应用家具</h3>
      <div class="target-list">
        <button v-for="group in matchGroups" :key="group.key" type="button" class="target-option" @click="selectGroup(group)">
          <span class="target-number">{{ group.targets.length }}</span>
          <span><strong>{{ group.label }}</strong><small>{{ groupSummary(group) }}</small><small v-if="group.targets.length > 1" class="group-note">同尺寸家具合并为一个目标</small></span>
          <b>可应用{{ group.targets.length > 1 ? ` ×${group.targets.length}` : '' }}</b>
        </button>
      </div>
    </template>

    <div v-if="!compatible" class="recovery">
      <button v-if="selected" type="button" class="primary" :disabled="busy" @click="emit('clearTarget')">选其他家具</button>
      <template v-if="match.variantRecovery">
        <button type="button" :disabled="busy" @click="focusVariants">换规格</button>
        <button type="button" data-testid="show-similar-variants" :disabled="busy || !similarVariants.length"
          :title="similarVariants.length ? undefined : '当前商品没有其他可用规格'" @click="showSimilar = !showSimilar">查看相近尺寸商品</button>
      </template>
    </div>
    <div v-if="showSimilar && match.variantRecovery" class="similar-list"><strong>相近尺寸商品</strong>
      <div v-for="variant in similarVariants" :key="variant.variantId"><span>{{ variant.displayName || variant.variantId }}</span>
        <button type="button" :data-testid="`use-variant-${variant.variantId}`" :disabled="busy" @click="emit('variant', variant.variantId)">使用此规格</button>
      </div>
    </div>
    <p v-if="replacement" class="replacement-note">该家具已有商品，确认后会替换商品绑定。家具位置、尺寸和排版不变。</p>
    <p class="match-help">只更新商品绑定，不自动改变家具尺寸、位置或排版。确认前可取消应用或重新选择。</p>
    <p v-if="error" role="alert" class="match-error">{{ error }}</p>
    <footer><button type="button" @click="emit('cancel')">取消应用</button>
      <button type="button" class="confirm" data-testid="confirm-match-product" :disabled="busy || !compatible" @click="emit('confirm')">
        {{ busy ? '处理中…' : replacement ? '确认替换并应用' : '确认应用' }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.match-panel{display:flex;min-height:0;height:100%;flex-direction:column;gap:11px;overflow-y:auto;padding:12px;background:#fff;color:var(--color-ink)}
.match-product{display:grid;grid-template-columns:64px minmax(0,1fr);align-items:center;gap:10px;padding-bottom:11px;border-bottom:1px solid var(--color-line)}
.match-product-image,.match-product-placeholder{width:64px;height:62px;display:grid;place-items:center;border:1px solid var(--color-line);background:var(--color-bg);color:var(--color-muted)}
.match-product h2{margin:0 0 5px;font-size:13px}.match-product p{margin:0;color:var(--color-muted);font-size:10px}
.variant-field{display:grid;gap:5px;color:var(--color-muted);font-size:10px}.variant-field select{width:100%;padding:8px;border:1px solid var(--color-accent-line);background:#fff;color:var(--color-ink);font-size:11px}
.match-status{display:flex;align-items:flex-start;gap:9px;padding:11px;border:1px solid var(--green-line, #9fc8b8);background:#eef7f2;color:var(--color-green)}
.match-status.warning{border-color:#dec39f;background:#fbf5ec;color:#9a642c}.match-status strong{display:block;font-size:12px}.match-status p{margin:4px 0 0;color:var(--color-muted);font-size:10px;line-height:1.55}
.status-mark{flex:none;width:18px;height:18px;display:grid;place-items:center;border:1px solid currentColor;font-size:11px;font-weight:700}
.dimension-card{display:grid;gap:8px;padding:11px;border:1px solid var(--color-line)}.dimension-card>div{display:grid;grid-template-columns:76px minmax(0,1fr);gap:8px;font-size:10px;line-height:1.5}.dimension-card span{color:var(--color-muted)}.dimension-card strong{font-weight:600}.dimension-card .range{color:var(--color-accent-ink)}
h3{margin:3px 0 -4px;font-size:11px}.target-list{display:grid;gap:7px}.target-option{display:grid;grid-template-columns:25px minmax(0,1fr) auto;align-items:center;gap:8px;padding:10px;border:1px solid #9fc8b8;background:#eef7f2;text-align:left}.target-option.selected{border:2px solid var(--color-accent);padding:9px;background:var(--color-accent-tint)}
.target-number{width:23px;height:23px;display:grid;place-items:center;background:var(--color-green);color:#fff;font-size:10px}.target-option strong{display:block;font-size:11px}.target-option small{display:block;margin-top:3px;color:var(--color-muted);font-size:9px}.target-option b{color:var(--color-green);font-size:10px}
.target-option .group-note{display:inline-block;margin-top:4px;padding:1px 5px;background:var(--color-accent-tint);color:var(--color-accent-ink);font-size:8px;white-space:nowrap}
.recovery{display:grid;gap:7px}.recovery button,.similar-list button{padding:9px;border:1px solid var(--color-accent-line);background:#fff;color:var(--color-accent-ink);font-size:11px}.recovery button.primary{border-color:var(--color-accent);background:var(--color-accent);color:#fff}
.similar-list{padding:9px;border:1px solid var(--color-line);background:var(--color-bg);font-size:10px}.similar-list>div{display:flex;align-items:center;justify-content:space-between;gap:7px;margin-top:8px}.similar-list button{padding:5px 7px;font-size:9px}
.match-help,.replacement-note{margin:0;color:var(--color-muted);font-size:10px;line-height:1.55}.replacement-note{padding:9px;background:#fff7e9;color:#8a6425}.match-error{margin:0;color:#a43b49;font-size:11px}
footer{display:grid;grid-template-columns:1fr 1.5fr;gap:8px;margin-top:auto;padding-top:3px}footer button{padding:10px;border:1px solid var(--color-accent-line);background:#fff;color:var(--color-accent-ink);font-size:11px}footer .confirm{border-color:var(--color-accent);background:var(--color-accent);color:#fff;font-weight:700}button:disabled{cursor:not-allowed;opacity:.45}
</style>
