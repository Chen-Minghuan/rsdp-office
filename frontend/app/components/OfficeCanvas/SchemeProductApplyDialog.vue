<script setup lang="ts">
import type { SchemeApplicationDialog } from '~/types/productScheme'

const props = defineProps<{ dialog: SchemeApplicationDialog | null; busy: boolean; error?: string }>()
const emit = defineEmits<{
  close: []
  confirmSingle: [variantId: string]
  applyPreview: []
}>()
const singleVariant = ref('')

watch(() => props.dialog, dialog => {
  singleVariant.value = dialog?.kind === 'single' && dialog.variants.length === 1 ? dialog.variants[0]!.variantId : ''
}, { immediate: true })
const previewCount = computed(() => props.dialog?.kind === 'batch-preview'
  ? props.dialog.preview.items.reduce((sum, item) => sum + item.quantity, 0) : 0)
const excludedCount = computed(() => props.dialog?.kind === 'batch-preview'
  ? props.dialog.preview.excluded.reduce((sum, item) => sum + item.quantity, 0) : 0)
const previewBlocked = computed(() => props.dialog?.kind === 'batch-preview'
  && (!props.dialog.preview.items.length || (props.dialog.source === 'combo' && props.dialog.preview.excluded.length > 0)))
</script>

<template>
  <div v-if="dialog" class="apply-overlay" @click.self="!busy && emit('close')">
    <section class="apply-dialog" role="dialog" aria-modal="true" aria-labelledby="scheme-apply-title" data-testid="scheme-product-apply-dialog">
      <header class="apply-header">
        <div>
          <h2 id="scheme-apply-title">{{ dialog.kind === 'single' ? '应用到当前家具' : dialog.title }}</h2>
          <p v-if="dialog.kind === 'single'">{{ dialog.targetLabel }} × {{ dialog.targetCount }} · 只影响当前选中的家具</p>
          <p v-else>确认后才会写入当前空间，已选家具不会被覆盖</p>
        </div>
        <button type="button" aria-label="关闭应用预览" :disabled="busy" @click="emit('close')">×</button>
      </header>

      <div class="apply-body">
        <template v-if="dialog.kind === 'single'">
          <div class="apply-target"><strong>{{ dialog.productName }}</strong><span>→</span><strong>{{ dialog.targetLabel }} × {{ dialog.targetCount }}</strong></div>
          <label v-if="dialog.variants.length > 1" class="apply-field">选择商品规格
            <select v-model="singleVariant" aria-label="选择应用规格" :disabled="busy">
              <option value="">请选择规格</option>
              <option v-for="variant in dialog.variants" :key="variant.variantId" :value="variant.variantId">{{ variant.displayName || variant.variantId }}</option>
            </select>
          </label>
          <p v-else class="apply-note">规格：{{ dialog.variants[0]?.displayName || dialog.variants[0]?.variantId }}</p>
          <p v-if="dialog.replacement" class="apply-note warning">该家具已有商品，确认后会替换商品绑定。家具位置、尺寸和排版不变，收藏也不会被删除。</p>
          <p v-else-if="dialog.targetCount > 1" class="apply-note">将应用到当前家具组的 {{ dialog.targetCount }} 件待选家具，其他家具组不受影响。</p>
          <p v-else class="apply-note">只更新商品绑定，不改变家具位置、尺寸和排版。</p>
        </template>

                <template v-else>
          <div class="apply-summary"><span><strong>{{ previewCount }}</strong>件可应用</span><span><strong>{{ dialog.preview.assignments.length }}</strong>个家具位置</span><span><strong>{{ excludedCount }}</strong>件不应用</span></div>
          <div class="apply-assignment-list">
            <div v-for="assignment in dialog.preview.assignments" :key="assignment.moduleId" class="apply-assignment-row">
              <span>{{ assignment.moduleLabel }}</span><b>→</b><span>{{ assignment.productName || assignment.rspuId }}<small>{{ assignment.variantName || assignment.variantId }}</small></span>
            </div>
            <div v-for="item in dialog.preview.excluded" :key="`${item.rspuId}-${item.variantId}`" class="apply-assignment-row excluded">
              <span>{{ item.rspuId }} × {{ item.quantity }}</span><b>—</b><span>{{ item.reason }}<small>本次不应用，收藏或组合仍保留</small></span>
            </div>
          </div>
          <p v-if="dialog.preview.excluded.length" class="apply-note error">组合必须完整匹配，当前存在无法应用的商品，请返回调整组合。</p>
        </template>
        <p v-if="error" role="alert" class="apply-error">{{ error }}</p>
      </div>

      <footer class="apply-footer">
        <button type="button" class="secondary" :disabled="busy" @click="emit('close')">取消</button>
        <button v-if="dialog.kind === 'single'" type="button" class="primary" data-testid="confirm-single-product" :disabled="busy || !singleVariant" @click="emit('confirmSingle', singleVariant)">{{ busy ? '应用中…' : dialog.replacement ? '确认替换并应用' : dialog.targetCount > 1 ? `确认应用 ${dialog.targetCount} 件` : '确认应用' }}</button>
                <button v-else type="button" class="primary" data-testid="confirm-batch-products" :disabled="busy || previewBlocked" @click="emit('applyPreview')">{{ busy ? '应用中…' : previewCount ? `确认应用 ${previewCount} 件` : '暂无可应用商品' }}</button>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.apply-overlay{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:24px;background:rgba(34,27,38,.38)}
.apply-dialog{width:min(660px,calc(100vw - 32px));max-height:calc(100vh - 64px);overflow:auto;background:#fff;border:1px solid var(--color-line);box-shadow:0 18px 55px rgba(41,27,51,.22)}
.apply-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:18px 20px 14px;border-bottom:1px solid var(--color-line)}
.apply-header h2{margin:0;font-size:17px}.apply-header p{margin:6px 0 0;color:var(--color-muted);font-size:11px}.apply-header button{border:0;background:transparent;color:var(--color-muted);font-size:22px}
.apply-body{display:grid;gap:13px;padding:17px 20px}.apply-target{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:12px;padding:13px;background:var(--color-bg);font-size:12px}.apply-target strong:last-child{text-align:right;color:var(--color-accent-ink)}
.apply-field{display:grid;gap:7px;font-size:12px}.apply-field select,.apply-setup-row select{width:100%;border:1px solid var(--color-accent-line);background:#fff;padding:9px;font-size:12px}
.apply-note{margin:0;padding:11px 12px;background:var(--color-accent-tint);color:var(--color-accent-ink);font-size:11px;line-height:1.65}.apply-note.warning{background:#fff7e9;color:#8a6425}.apply-note.error{background:#fff0f1;color:#a43b49}
.apply-setup-list,.apply-assignment-list{display:grid;gap:8px}.apply-setup-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(150px,1fr);align-items:center;gap:12px;padding:10px;border:1px solid var(--color-line);font-size:12px}.apply-setup-row .unavailable{color:var(--color-muted);font-size:10px}
.apply-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.apply-summary span{padding:11px;background:var(--color-bg);color:var(--color-muted);font-size:10px}.apply-summary strong{display:block;color:var(--color-accent-ink);font-size:19px}
.apply-assignment-row{display:grid;grid-template-columns:1fr auto 1.4fr;gap:10px;padding:11px;border:1px solid var(--color-line);font-size:11px}.apply-assignment-row b{color:var(--color-accent)}.apply-assignment-row small{display:block;margin-top:4px;color:var(--color-muted)}.apply-assignment-row.excluded{background:var(--color-bg);color:var(--color-muted)}
.apply-error{margin:0;color:#a43b49;font-size:11px}.apply-footer{display:flex;justify-content:flex-end;gap:9px;padding:14px 20px;border-top:1px solid var(--color-line)}.apply-footer button{min-width:96px;padding:9px 14px;font-size:12px;font-weight:600}.apply-footer .secondary{border:1px solid var(--color-line);background:#fff;color:var(--color-muted)}.apply-footer .primary{border:1px solid var(--color-accent);background:var(--color-accent);color:#fff}.apply-footer button:disabled{opacity:.45}
</style>
