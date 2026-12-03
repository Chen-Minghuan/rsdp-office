<script setup lang="ts">
import type { QuotationFee, QuotationRecordLine } from '~/types/office'

const props = defineProps<{
  projectName: string
  pricingLabel: string
  showCost: boolean
  moneyDigits: number
  generatedAt: string
  rows: QuotationRecordLine[]
  fees: QuotationFee[]
  goodsTotal: number
  feeTotal: number
  grandTotal: number
  confirming: boolean
  downloading: boolean
  error: string
  confirmedRevision: number | null
  confirmedAt: string | null
  checkingConfirmed: boolean
  proposalError: string
}>()

const emit = defineEmits<{
  confirm: []
  confirmDownload: []
  downloadDraft: []
  cancel: []
}>()

const dialog = ref<HTMLElement | null>(null)
const busy = computed(() => props.confirming || props.downloading)
const confirmed = computed(() => props.confirmedRevision !== null && props.confirmedAt !== null)
const confirmDownloadDisabled = computed(() => busy.value || props.checkingConfirmed || !!props.proposalError)
const confirmDisabled = computed(() => confirmDownloadDisabled.value || confirmed.value)
const confirmLabel = computed(() => props.confirming ? '确认中…' : props.checkingConfirmed ? '核对中…' : confirmed.value ? '已确认' : '确认')
const confirmDownloadLabel = computed(() => props.downloading ? '下载中…' : props.confirming ? '确认中…' : props.checkingConfirmed ? '核对中…' : confirmed.value ? '下载 Excel' : '确认并下载 Excel')
const confirmedTime = computed(() => (props.confirmedAt || '')
  .replace('T', ' ')
  .replace(/\.\d+(?=(?:Z|[+-]\d{2}:?\d{2})?$)/, '')
  .replace(/(?:Z|[+-]\d{2}:?\d{2})$/, ''))

onMounted(() => dialog.value?.focus())

function cancel() {
  if (!busy.value) emit('cancel')
}

function confirm() {
  if (confirmDisabled.value) return
  emit('confirm')
}

function confirmDownload() {
  if (confirmDownloadDisabled.value) return
  emit('confirmDownload')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
    return
  }
  if (event.key !== 'Tab' || !dialog.value) return
  const focusable = Array.from(dialog.value.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'))
  if (!focusable.length) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function amount(value: number | null | undefined, digits = props.moneyDigits) {
  if (value === null || value === undefined) return '—'
  return `¥${Number(value).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" @click.self="cancel">
      <section
        ref="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quotation-preview-title"
        data-testid="quotation-preview-dialog"
        tabindex="-1"
        class="flex max-h-[90vh] w-full max-w-6xl flex-col border border-line bg-white outline-none"
        @keydown="onKeydown"
      >
        <header class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 id="quotation-preview-title" class="text-base font-bold">报价单 Excel 预览</h2>
          </div>
          <button
            v-if="!confirmed"
            type="button"
            class="shrink-0 border border-line px-3 py-2 text-sm text-bronze-dark disabled:opacity-50"
            :disabled="busy"
            @click="emit('downloadDraft')"
          >下载草稿</button>
        </header>

        <div class="overflow-auto p-4">
          <div class="min-w-[900px] border border-[#b8b8b8] text-sm">
            <div class="border-b border-[#b8b8b8] px-3 py-3 text-left text-lg font-bold md:text-center">{{ projectName }} · 项目报价单</div>
            <div class="grid grid-cols-2 border-b border-[#b8b8b8] text-xs">
              <div class="border-r border-[#b8b8b8] px-3 py-2">项目：{{ projectName }}</div>
              <div class="px-3 py-2">{{ pricingLabel }} · {{ generatedAt }}</div>
            </div>
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-[#f3f0ec] text-left text-xs">
                  <th class="border border-[#c8c8c8] px-2 py-2 font-medium">商品</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 font-medium">楼层 / 空间</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 font-medium">规格</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">数量</th>
                  <th v-if="showCost" class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">出厂价</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">成交单价</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">小计</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="`${row.floorId}|${row.zoneId}|${row.productId}`">
                  <td class="border border-[#c8c8c8] px-2 py-2">
                    <div>{{ row.productName }}</div>
                    <div v-if="row.issue" class="mt-0.5 text-xs text-red-700">{{ row.issue }}</div>
                  </td>
                  <td class="border border-[#c8c8c8] px-2 py-2">{{ row.floorName }} / {{ row.zoneName }}</td>
                  <td class="border border-[#c8c8c8] px-2 py-2">{{ row.variant || '—' }}</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ row.qty }}</td>
                  <td v-if="showCost" class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(row.factoryPrice, 2) }}</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(row.unitPrice) }}</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(row.subtotal) }}</td>
                </tr>
                <tr v-for="(fee, index) in fees" :key="`${fee.name}-${index}`">
                  <td class="border border-[#c8c8c8] px-2 py-2" :colspan="showCost ? 6 : 5">{{ fee.name }}</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(fee.amount) }}</td>
                </tr>
                <tr class="bg-[#faf7f3] font-semibold">
                  <td class="border border-[#c8c8c8] px-2 py-2" :colspan="showCost ? 6 : 5">商品小计</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(goodsTotal) }}</td>
                </tr>
                <tr class="bg-[#faf7f3] font-semibold">
                  <td class="border border-[#c8c8c8] px-2 py-2" :colspan="showCost ? 6 : 5">费用合计</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(feeTotal) }}</td>
                </tr>
                <tr class="bg-[#f3f0ec] font-bold">
                  <td class="border border-[#c8c8c8] px-2 py-2" :colspan="showCost ? 6 : 5">商品报价合计</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right text-bronze-dark tabular-nums">{{ amount(grandTotal) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <p v-if="error || proposalError" role="alert" class="mx-4 mb-3 border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{{ error || proposalError }}</p>
        <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
          <p v-if="checkingConfirmed" data-testid="quotation-match-checking" class="text-xs text-muted">正在核对已确认版本…</p>
          <p v-else-if="confirmed" data-testid="quotation-confirmed-meta" class="text-xs text-muted">
            第 {{ confirmedRevision }} 版 · 确认于 {{ confirmedTime }}
          </p>
          <span v-else />
          <div class="ml-auto flex shrink-0 gap-2">
            <button
              type="button"
              data-testid="quotation-confirm-button"
              :data-checking="checkingConfirmed ? 'true' : 'false'"
              class="bg-bronze px-5 py-2 text-sm text-white disabled:opacity-50"
              :disabled="confirmDisabled"
              @click="confirm"
            >
              {{ confirmLabel }}
            </button>
            <button
              type="button"
              data-testid="quotation-confirm-download-button"
              class="border border-line px-5 py-2 text-sm text-bronze-dark disabled:opacity-50"
              :disabled="confirmDownloadDisabled"
              @click="confirmDownload"
            >
              {{ confirmDownloadLabel }}
            </button>
            <button type="button" class="border border-line px-5 py-2 text-sm text-[#5f5b56] disabled:opacity-50" :disabled="busy" @click="cancel">取消</button>
          </div>
        </footer>
      </section>
    </div>
  </Teleport>
</template>
