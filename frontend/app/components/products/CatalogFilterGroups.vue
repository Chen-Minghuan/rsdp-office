<script setup lang="ts">
import type { CatalogFacetOption, CatalogFacets, CatalogProductFilters } from '~/types/imported-products'
import { catalogColorSwatch, isLightCatalogSwatch } from '~/utils/catalogColorSwatches'

const props = withDefaults(defineProps<{
  filters: CatalogProductFilters
  facets: CatalogFacets | null
  categories: Array<{ value: string, label: string }>
  category: string
  categoryDisabled?: boolean
  /** 快捷颜色：来自 facets 顶层 colors（本地+公共合并），单选且不触发高级筛选 */
  colorOptions?: string[]
  color: string
  colorDisabled?: boolean
  /** 公共库关闭时禁用高级筛选组（仅作用于公共库）；快捷颜色与商品分类不受限 */
  disabled?: boolean
  loading?: boolean
}>(), {
  categoryDisabled: false,
  colorOptions: () => [],
  colorDisabled: false,
  disabled: false,
  loading: false,
})

const emit = defineEmits<{
  toggle: [key: keyof CatalogProductFilters, code: string]
  clearGroup: [keys: Array<keyof CatalogProductFilters>]
  selectCategory: [value: string]
  selectColor: [value: string]
  clearColorMaterial: []
  clearAll: []
}>()

const HEAD_GROUPS = [
  { key: 'levels', label: '产品等级' },
  { key: 'spaceTypes', label: '空间场景' },
  { key: 'productTypes', label: '产品品类' },
] as const

const TAIL_GROUPS = [
  { key: 'features', label: '功能特点' },
  { key: 'widthRanges', label: '尺寸分类' },
  { key: 'legTypes', label: '桌脚分类' },
  { key: 'storageTypes', label: '收纳分类' },
] as const

function optionsFor(key: keyof CatalogProductFilters): CatalogFacetOption[] {
  return props.facets?.groups?.[key] ?? []
}

function isSelected(key: keyof CatalogProductFilters, code: string) {
  return (props.filters[key] ?? []).some(value => String(value) === code)
}

function selectedCount(keys: ReadonlyArray<keyof CatalogProductFilters>) {
  return keys.reduce((total, key) => total + (props.filters[key]?.length ?? 0), 0)
}

function hasGroupContent(key: keyof CatalogProductFilters) {
  return optionsFor(key).length > 0 || selectedCount([key]) > 0
}

/** 本地分类 label 可能带「 · 编码」后缀；比较时去掉后缀与末尾「类」字。 */
function categoryBaseName(label: string) {
  const name = label.split(' · ')[0]!.trim()
  return name.endsWith('类') ? name.slice(0, -1) : name
}

const categoryChips = computed(() => {
  const productTypes = optionsFor('productTypes')
  return props.categories.filter(option => {
    const full = option.label.trim()
    const base = categoryBaseName(option.label)
    return !productTypes.some((item) => {
      const typeLabel = item.label.trim()
      return typeLabel === full || typeLabel === base || categoryBaseName(item.label) === base
    })
  })
})

const materialOptions = computed(() => optionsFor('materials'))
const colorChipViews = computed(() => {
  const views = props.colorOptions.map(value => ({ value, hex: catalogColorSwatch(value), legacy: false }))
  // 旧缓存/旧链接恢复的组合颜色不在当前 facets 选项里时，追加一个选中态 chip 供识别与取消。
  if (props.color && !props.colorOptions.includes(props.color)) {
    views.push({ value: props.color, hex: catalogColorSwatch(props.color), legacy: true })
  }
  return views
})
const hasColorMaterial = computed(() => colorChipViews.value.length > 0 || materialOptions.value.length > 0 || selectedCount(['materials']) > 0)
const visibleHeadGroups = computed(() => HEAD_GROUPS.filter(group => hasGroupContent(group.key)))
const visibleTailGroups = computed(() => TAIL_GROUPS.filter(group => hasGroupContent(group.key)))
const hasExistingFacets = computed(() => !!props.facets || props.colorOptions.length > 0 || props.categories.length > 0)
</script>

<template>
  <div class="catalog-filter-groups" aria-label="分组筛选" :aria-busy="loading || undefined">
    <p class="filter-scope-note">等级、空间、品类、材质、功能等筛选仅作用于公共库，勾选后本地商品不参与结果。</p>
    <p v-if="disabled" class="filter-scope-note">公共库已关闭，以下公共筛选暂不可选。</p>
    <template v-if="loading && !hasExistingFacets">
      <p role="status" class="filter-scope-note">正在加载筛选选项…</p>
      <div class="filter-skeleton" data-testid="filter-groups-skeleton" aria-hidden="true">
        <div v-for="block in 3" :key="block" class="filter-skeleton-group">
          <div class="skeleton-bar skeleton-label" />
          <div class="skeleton-chip-row">
            <span v-for="chip in 4" :key="chip" class="skeleton-bar skeleton-chip" :style="{ width: `${44 + (chip * 11) % 24}px` }" />
          </div>
        </div>
      </div>
    </template>
    <p v-else-if="loading" role="status" class="filter-updating" data-testid="filter-groups-updating">筛选选项更新中…</p>

    <section v-for="group in visibleHeadGroups" :key="group.key" :data-testid="`filter-group-${group.key}`"
      class="filter-group" :aria-label="group.label">
      <div class="filter-head">
        <span class="filter-label">{{ group.label }}</span>
        <button type="button" class="filter-clear" :disabled="selectedCount([group.key]) === 0 || disabled"
          @click="emit('clearGroup', [group.key])">清空</button>
      </div>
      <div class="chip-list">
        <button v-for="option in optionsFor(group.key)" :key="option.code" type="button" class="chip"
          :data-testid="`filter-chip-${group.key}`" :data-value="option.code"
          :class="{ on: isSelected(group.key, option.code) }" :aria-pressed="isSelected(group.key, option.code)"
          :disabled="disabled || (option.disabled && !isSelected(group.key, option.code))"
          @click="emit('toggle', group.key, option.code)">{{ option.label }}</button>
      </div>
    </section>

    <section v-if="categoryChips.length" data-testid="filter-group-category" class="filter-group" aria-label="商品分类">
      <div class="filter-head">
        <span class="filter-label">商品分类</span>
        <button type="button" class="filter-clear" :disabled="!category" @click="emit('selectCategory', '')">清空</button>
      </div>
      <div class="chip-list">
        <button v-for="option in categoryChips" :key="option.value" type="button" class="chip"
          data-testid="filter-chip-category" :data-value="option.value"
          :class="{ on: category === option.value }" :aria-pressed="category === option.value"
          :disabled="categoryDisabled" @click="emit('selectCategory', category === option.value ? '' : option.value)">{{ option.label }}</button>
      </div>
    </section>

    <section v-if="hasColorMaterial" data-testid="filter-group-color-material" class="filter-group" aria-label="颜色材质">
      <div class="filter-head">
        <span class="filter-label">颜色材质</span>
        <button type="button" class="filter-clear" :disabled="!color && selectedCount(['materials']) === 0"
          @click="emit('clearColorMaterial')">清空</button>
      </div>
      <template v-if="colorChipViews.length">
        <span class="filter-sublabel">颜色</span>
        <div class="chip-list" data-testid="filter-colors">
          <button v-for="item in colorChipViews" :key="item.value" type="button" class="chip"
            data-testid="filter-chip-color" :data-value="item.value"
            :title="item.legacy ? '旧版颜色写法（组合色），点击取消筛选' : undefined"
            :class="{ on: color === item.value }" :aria-pressed="color === item.value"
            :disabled="colorDisabled" @click="emit('selectColor', color === item.value ? '' : item.value)">
            <span v-if="item.hex" class="dot" aria-hidden="true"
              :class="{ 'is-light': isLightCatalogSwatch(item.hex) }" :style="{ backgroundColor: item.hex }" />
            {{ item.value }}
          </button>
        </div>
      </template>
      <template v-if="materialOptions.length">
        <span class="filter-sublabel">材质</span>
        <div class="chip-list" data-testid="filter-materials">
          <button v-for="option in materialOptions" :key="option.code" type="button" class="chip"
            data-testid="filter-chip-materials" :data-value="option.code"
            :class="{ on: isSelected('materials', option.code) }" :aria-pressed="isSelected('materials', option.code)"
            :disabled="disabled || (option.disabled && !isSelected('materials', option.code))"
            @click="emit('toggle', 'materials', option.code)">{{ option.label }}</button>
        </div>
      </template>
    </section>

    <section v-for="group in visibleTailGroups" :key="group.key" :data-testid="`filter-group-${group.key}`"
      class="filter-group" :aria-label="group.label">
      <div class="filter-head">
        <span class="filter-label">{{ group.label }}</span>
        <button type="button" class="filter-clear" :disabled="selectedCount([group.key]) === 0 || disabled"
          @click="emit('clearGroup', [group.key])">清空</button>
      </div>
      <div class="chip-list">
        <button v-for="option in optionsFor(group.key)" :key="option.code" type="button" class="chip"
          :data-testid="`filter-chip-${group.key}`" :data-value="option.code"
          :class="{ on: isSelected(group.key, option.code) }" :aria-pressed="isSelected(group.key, option.code)"
          :disabled="disabled || (option.disabled && !isSelected(group.key, option.code))"
          @click="emit('toggle', group.key, option.code)">{{ option.label }}</button>
      </div>
    </section>

    <button type="button" class="filter-reset-all" title="清空全部筛选" @click="emit('clearAll')">
      <AppIcon name="reset" size="3.5" />
      <span>全部清除</span>
    </button>
  </div>
</template>

<style scoped>
.catalog-filter-groups { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.filter-scope-note { margin: 0; font-size: 11px; line-height: 1.5; color: var(--color-muted); }
.filter-updating { margin: 0; font-size: 11px; line-height: 1.4; color: var(--color-accent-ink); }
.filter-skeleton { display: flex; flex-direction: column; gap: 14px; }
.filter-skeleton-group { display: flex; flex-direction: column; gap: 6px; }
.skeleton-bar { display: block; background: #eceaf0; }
.skeleton-label { width: 56px; height: 12px; }
.skeleton-chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
.skeleton-chip { height: 26px; border: 1px solid #f2f0f5; }
.filter-group { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.filter-head { display: flex; align-items: center; justify-content: space-between; }
.filter-label { font-size: 12.5px; font-weight: 600; color: var(--color-ink); }
.filter-sublabel { font-size: 11px; font-weight: 500; color: var(--color-muted); }
.filter-clear { border: none; background: none; padding: 0; font-family: inherit; font-size: 10.5px; color: var(--color-muted); cursor: pointer; }
.filter-clear:hover:not(:disabled) { color: var(--color-accent-ink); }
.filter-clear:disabled { opacity: 0.4; cursor: default; }
/* 约 6 行 chip 高度：每行约 27px、行距 6px，超出后组内滚动，不设“展开全部”。 */
.chip-list { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 6px; max-height: 188px; overflow-y: auto; scrollbar-color: #d2d2d7 transparent; scrollbar-width: thin; }
.chip { display: inline-flex; align-items: center; gap: 5px; min-height: 26px; padding: 4px 9px; border: 1px solid transparent; background: transparent; font-family: inherit; font-size: 11px; line-height: 16px; color: var(--color-muted); cursor: pointer; }
.chip:hover:not(:disabled) { color: var(--color-accent-ink); }
.chip.on { background: var(--color-accent-tint); border-color: var(--color-accent); color: var(--color-accent-ink); }
.chip:disabled { opacity: 0.4; cursor: not-allowed; }
.chip.on:disabled { opacity: 0.65; }
/* main.css 全局强制直角，色块单独恢复圆形。 */
.chip .dot { width: 9px; height: 9px; flex: none; border: 1px solid rgba(0, 0, 0, 0.14); border-radius: 50% !important; }
.chip .dot.is-light { border-color: rgba(0, 0, 0, 0.32); }
.filter-reset-all { display: inline-flex; align-self: flex-start; align-items: center; gap: 6px; border: 1px solid var(--color-accent-line); background: #fff; padding: 5px 12px; font-size: 12px; color: var(--color-accent-ink); cursor: pointer; }
.filter-reset-all:hover { background: var(--color-accent-tint); }
</style>
