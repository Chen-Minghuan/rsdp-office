<script setup lang="ts">
import { localReferencePrice } from '~/utils/localReferencePrice'

const props = withDefaults(defineProps<{
  variants: {
    id: string
    name?: string | null
    dimensions?: string | null
    color?: string | null
    material?: string | null
    referencePrice?: number | null
    packageCount?: number | null
    packageVolumeCbm?: number | null
    grossWeight?: number | null
    status?: string
    grades?: string[]
  }[]
  productMaterial?: string | null
  selectionDisabled?: boolean
  /** 选品模式下即便只有一条规格，也保留下拉用于在「核验期间禁用规格」回归中断言。 */
  alwaysShowSelect?: boolean
  editorial?: boolean
  selectedGrade?: string
}>(), { alwaysShowSelect: false, editorial: false, selectedGrade: '' })

const selectedId = defineModel<string>('selectedId', { default: '' })
const radioGroup = useId()
const checkedIds = ref<string[]>([])
const actionTip = ref('')
const selected = computed(() => props.variants.find(variant => variant.id === selectedId.value) ?? props.variants[0])
const singleName = computed(() => {
  const variant = selected.value
  if (props.variants.length !== 1 || !variant?.name) return ''
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '').replace(/mm$/, '').replaceAll('×', 'x')
  return normalize(variant.name) === normalize(variant.dimensions ?? '') ? '' : variant.name
})
const packaging = computed(() => {
  const variant = selected.value
  return [
    { label: '包数', value: variant?.packageCount },
    { label: '体积（CBM）', value: variant?.packageVolumeCbm },
    { label: '重量（原表值）', value: variant?.grossWeight },
  ].filter(field => field.value != null)
})
const visibleEditorialVariants = computed(() => {
  if (props.variants.length <= 4) return props.variants
  const top = props.variants.slice(0, 4)
  if (selected.value && !top.some(variant => variant.id === selected.value!.id)) {
    return [...props.variants.slice(0, 3), selected.value]
  }
  return top
})
const subtotalText = computed(() => {
  const picked = props.variants.filter(variant => checkedIds.value.includes(variant.id))
  if (!picked.length || picked.some(variant => variant.referencePrice == null)) return '待核'
  const total = picked.reduce((sum, variant) => sum + Number(variant.referencePrice || 0), 0)
  return `¥ ${total.toLocaleString('zh-CN', { minimumFractionDigits: total % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`
})

watch(() => props.variants, (list) => {
  const validIds = new Set(list.map(item => item.id))
  checkedIds.value = checkedIds.value.filter(id => validIds.has(id))
})

function toggleChecked(id: string) {
  checkedIds.value = checkedIds.value.includes(id)
    ? checkedIds.value.filter(item => item !== id)
    : [...checkedIds.value, id]
}

function selectRow(id: string) {
  if (props.selectionDisabled) return
  selectedId.value = id
}
</script>

<template>
  <section v-if="editorial" class="min-w-0" aria-labelledby="catalog-product-specifications">
    <div class="flex flex-wrap items-center gap-3">
      <div class="flex items-center gap-2">
        <span class="h-4 w-1 shrink-0 bg-accent" aria-hidden="true" />
        <h2 id="catalog-product-specifications" class="text-sm font-bold text-ink">规格与报价</h2>
      </div>
      <span v-if="selectedGrade" class="text-xs font-medium text-accent-ink">所选规格等级：{{ selectedGrade }}级</span>
    </div>

    <div v-if="selected" class="mt-2.5 space-y-2.5">
      <div v-if="variants.length === 1" class="overflow-x-auto">
        <table class="w-full border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-line text-[11px] font-medium text-muted">
              <th class="py-1.5 pr-3 font-medium">规格</th>
              <th class="py-1.5 pr-3 font-medium">尺寸 (mm)</th>
              <th class="py-1.5 text-right font-medium">含税单价</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="py-2.5 pr-3 align-top font-semibold text-ink">
                {{ selected.name || singleName || '标准规格' }}
              </td>
              <td class="py-2.5 pr-3 align-top text-muted">
                <div>外形尺寸：<span class="text-ink tabular-nums" data-testid="catalog-product-dimensions">{{ selected.dimensions || '—' }}</span></div>
                <div v-if="packaging.length || selected.status" class="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted">
                  <span v-for="field in packaging" :key="field.label">{{ field.label }} {{ field.value }}</span>
                  <span v-if="selected.status">{{ selected.status === 'active' ? '有效' : selected.status }}</span>
                </div>
              </td>
              <td class="py-2.5 text-right align-top font-bold tabular-nums" :class="selected.referencePrice == null ? 'text-muted' : 'text-ink'">
                {{ localReferencePrice(selected.referencePrice) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <template v-else>
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-left text-xs">
            <thead>
              <tr class="border-b border-line text-[11px] font-medium text-muted">
                <th class="w-8 py-1.5 pr-2 font-medium" aria-label="勾选报价" />
                <th class="py-1.5 pr-3 font-medium">规格 / 模块</th>
                <th class="py-1.5 pr-3 font-medium">尺寸 (mm)</th>
                <th class="py-1.5 text-right font-medium">含税单价</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(variant, index) in visibleEditorialVariants"
                :key="variant.id"
                class="cursor-pointer border-b border-line/70 transition"
                :class="variant.id === selected.id ? 'bg-accent-tint/60' : 'hover:bg-bg/70'"
                @click="selectRow(variant.id)"
              >
                <td class="py-2 pr-2" @click.stop>
                  <input
                    type="checkbox"
                    :checked="checkedIds.includes(variant.id)"
                    :disabled="selectionDisabled"
                    :aria-label="`勾选 ${variant.name || `规格 ${index + 1}`}`"
                    class="size-3.5 accent-accent"
                    @change="toggleChecked(variant.id)"
                  >
                </td>
                <td class="py-2 pr-3 font-medium text-ink">
                  <label class="inline-flex cursor-pointer items-center gap-1.5" @click.stop>
                    <input type="radio" :name="radioGroup" :checked="variant.id === selected.id" :disabled="selectionDisabled"
                      :aria-label="`选用 ${variant.name || `规格 ${index + 1}`}`" class="size-3.5 accent-accent"
                      @change="selectRow(variant.id)">
                    <span>{{ variant.name || `规格 ${index + 1}` }}<small v-if="variant.grades?.length" class="ml-1.5 text-muted">{{ variant.grades.join('/') }}级</small></span>
                  </label>
                </td>
                <td class="py-2 pr-3 text-muted tabular-nums">
                  <span :data-testid="variant.id === selected.id ? 'catalog-product-dimensions' : undefined">{{ variant.dimensions || '—' }}</span>
                </td>
                <td class="py-2 text-right font-semibold tabular-nums" :class="variant.referencePrice == null ? 'text-muted' : 'text-ink'">
                  {{ localReferencePrice(variant.referencePrice) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span class="text-xs text-muted">含税合计：</span>
            <strong class="text-base font-bold text-ink tabular-nums">{{ subtotalText }}</strong>
            <span class="text-[11px] text-muted">勾选规格后查看组合价格与清单</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="border border-line bg-white px-3 py-1.5 text-xs font-medium text-muted transition hover:border-accent-line hover:text-accent-ink" @click="actionTip = '组合与清单带出功能开发中'">
              加入组合
            </button>
            <button type="button" class="border border-line bg-white px-3 py-1.5 text-xs font-medium text-muted transition hover:border-accent-line hover:text-accent-ink" @click="actionTip = '组合与清单带出功能开发中'">
              带出到提案册 / 全案清单
            </button>
          </div>
        </div>
        <p v-if="actionTip" role="status" class="text-[11px] text-muted">{{ actionTip }}</p>
      </template>

      <label v-if="variants.length > 4 || alwaysShowSelect" class="flex items-center gap-2 pt-0.5 text-[11px] text-muted">
        <span class="shrink-0">选择规格</span>
        <select :value="selected.id" :disabled="selectionDisabled" aria-label="选择规格"
          class="min-w-0 flex-1 border border-line bg-white px-2 py-1 text-xs text-ink"
          @change="selectedId = ($event.target as HTMLSelectElement).value">
          <option v-for="(variant, index) in variants" :key="variant.id" :value="variant.id">
            {{ variant.name || `规格 ${index + 1}` }}
          </option>
        </select>
      </label>
    </div>
    <p v-else class="mt-3 border-t border-line pt-3 text-sm text-muted">暂无规格信息</p>
  </section>

  <section v-else class="min-w-0 border border-line bg-white p-4 sm:p-5" aria-labelledby="catalog-product-specifications">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 id="catalog-product-specifications" class="text-base font-semibold">商品规格</h2>
      <span v-if="variants.length" class="text-xs text-muted">{{ variants.length }} 个规格</span>
    </div>
    <div v-if="selected" class="mt-4 space-y-4">
      <label v-if="variants.length > 1 || alwaysShowSelect" class="grid gap-1.5 text-xs font-medium text-muted">
        选择规格
        <select :value="selected.id" :disabled="selectionDisabled" aria-label="选择规格"
          class="w-full min-w-0 border border-line bg-white px-3 py-2.5 text-sm font-medium text-ink"
          @change="selectedId = ($event.target as HTMLSelectElement).value">
          <option v-for="(variant, index) in variants" :key="variant.id" :value="variant.id">
            {{ variant.name || `规格 ${index + 1}` }}
          </option>
        </select>
      </label>
      <dl class="grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-6">
        <div v-if="singleName" class="col-span-2 min-w-0">
          <dt class="text-xs text-muted">规格名称</dt>
          <dd class="mt-1 break-words text-sm font-medium">{{ singleName }}</dd>
        </div>
        <div class="col-span-2 min-w-0 border-l-2 border-accent bg-accent-tint px-3.5 py-3 sm:px-4">
          <dt class="text-xs font-medium text-accent-ink">尺寸</dt>
          <dd class="mt-1 break-words text-xl font-semibold tracking-tight text-ink tabular-nums sm:text-[25px]" data-testid="catalog-product-dimensions">
            {{ selected.dimensions || '—' }}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted">颜色</dt>
          <dd class="mt-1 break-words text-sm font-medium">{{ selected.color || '—' }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-muted">材质</dt>
          <dd class="mt-1 break-words text-sm font-medium">{{ selected.material || productMaterial || '—' }}</dd>
        </div>
        <div v-if="selected.referencePrice !== undefined" class="min-w-0">
          <dt class="sr-only">价格</dt>
          <dd class="mt-1 break-words text-sm font-semibold tabular-nums" :class="selected.referencePrice == null ? 'text-muted' : 'text-accent-ink'">
            {{ localReferencePrice(selected.referencePrice) }}
          </dd>
        </div>
        <div v-for="field in packaging" :key="field.label" class="min-w-0">
          <dt class="text-xs text-muted">{{ field.label }}</dt>
          <dd class="mt-1 break-words text-sm font-medium tabular-nums">{{ field.value }}</dd>
        </div>
        <div v-if="selected.status" class="min-w-0">
          <dt class="text-xs text-muted">规格状态</dt>
          <dd class="mt-1 break-words text-sm font-medium" :class="selected.status === 'active' ? 'text-green' : 'text-muted'">
            {{ selected.status === 'active' ? '有效' : selected.status }}
          </dd>
        </div>
      </dl>
    </div>
    <p v-else class="mt-4 border-t border-line pt-4 text-sm text-muted">暂无规格信息</p>
  </section>
</template>
