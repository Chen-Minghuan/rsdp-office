<script setup lang="ts">
import type { ProposalCsvGroup } from '~/utils/proposalCsv'

const props = defineProps<{
  projectName: string
  groups: ProposalCsvGroup[]
  total: number
  exporting: boolean
  error?: string | null
}>()

const emit = defineEmits<{ confirm: []; cancel: [] }>()

const dialog = ref<HTMLElement | null>(null)
onMounted(() => dialog.value?.focus())

function cancel() {
  if (!props.exporting) emit('cancel')
}

function confirm() {
  if (!props.exporting) emit('confirm')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancel()
  }
}

function amount(value: number | null | undefined) {
  if (value === null || value === undefined) return '—'
  return `¥${Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" @click.self="cancel">
      <section
        ref="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="proposal-csv-export-title"
        data-testid="proposal-csv-export-dialog"
        tabindex="-1"
        class="flex max-h-[90vh] w-full max-w-4xl flex-col border border-line bg-white outline-none"
        @keydown="onKeydown"
      >
        <header class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id="proposal-csv-export-title" class="text-base font-bold">方案清单 CSV 预览</h2>
        </header>

        <div class="overflow-auto p-4">
          <div class="min-w-[640px] border border-[#b8b8b8] text-sm">
            <div class="border-b border-[#b8b8b8] px-3 py-3 text-left text-lg font-bold md:text-center">{{ projectName }} · 方案清单</div>
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-[#f3f0ec] text-left text-xs">
                  <th class="border border-[#c8c8c8] px-2 py-2 font-medium">楼层 / 空间</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 font-medium">商品名称</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 font-medium">规格</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">数量</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">参考单价</th>
                  <th class="border border-[#c8c8c8] px-2 py-2 text-right font-medium">参考小计</th>
                </tr>
              </thead>
              <tbody>
                <template v-for="(group, groupIndex) in groups" :key="`space-${group.zoneName}-${groupIndex}`">
                  <tr v-for="(row, rowIndex) in group.rows" :key="`${row.productId}-${rowIndex}`">
                    <td v-if="rowIndex === 0" :rowspan="group.rows.length" class="border border-[#c8c8c8] px-2 py-2 align-middle font-semibold" data-testid="proposal-csv-space">{{ group.zoneName }}</td>
                    <td class="border border-[#c8c8c8] px-2 py-2">{{ row.name || '—' }}</td>
                    <td class="border border-[#c8c8c8] px-2 py-2">{{ row.variant || '—' }}</td>
                    <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ row.qty }}</td>
                    <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(row.price) }}</td>
                    <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(row.subtotal) }}</td>
                  </tr>
                  <tr class="bg-[#f7f3fa] font-semibold text-[#4d3566]" data-testid="proposal-csv-space-subtotal">
                    <td class="border border-[#c8c8c8] px-2 py-2" colspan="5">{{ group.zoneName }}合计</td>
                    <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(group.subtotal) }}</td>
                  </tr>
                </template>
                <tr class="bg-[#faf7f3] font-semibold" data-testid="proposal-csv-grand-total">
                  <td class="border border-[#c8c8c8] px-2 py-2" colspan="5">商品合计</td>
                  <td class="border border-[#c8c8c8] px-2 py-2 text-right tabular-nums">{{ amount(total) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <p v-if="error" role="alert" class="mx-4 mb-3 border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{{ error }}</p>
        <footer class="flex items-center justify-end gap-2 border-t border-line px-4 py-3">
          <button type="button" class="border border-line px-5 py-2 text-sm text-[#5f5b56] disabled:opacity-50" :disabled="exporting" @click="cancel">取消</button>
          <button
            type="button"
            data-testid="proposal-csv-export-confirm"
            class="border border-accent bg-accent px-5 py-2 text-sm text-white disabled:opacity-50"
            :disabled="exporting"
            @click="confirm"
          >{{ exporting ? '导出中…' : '导出方案清单' }}</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>
