<script setup lang="ts">
import type { ZoneObject } from '~/types/office'
import type { LayoutPreview } from '~/types/layoutPlanning'
import type { LayoutReferenceEditing } from '~/types/layoutPlanning'
import type { OfficeModuleTemplate } from '~/types/officeModule'
import { furnitureById } from '~/utils/manualFurniture'
import { ZONE_TYPES } from '~/utils/sample'

const store = useOfficeStore()
const guard = useRecognitionGuard()
const selectedId = defineModel<string | null>('selectedId')
const schemeSource = defineModel<'project' | 'favorites' | 'style'>('schemeSource', { default: 'project' })
const schemeStep = defineModel<'layout' | 'select'>('schemeStep', { default: 'layout' })
const referenceEditing = defineModel<LayoutReferenceEditing | null>('referenceEditing', { required: true })
/** 画布上实时（可能已被用户拖动调整）的排版预览，应用时以它为准。 */
const props = defineProps<{ currentPreview?: LayoutPreview | null; openSelection?: boolean; allowedRspuIds?: string[] }>()
const emit = defineEmits<{ preview: [value: LayoutPreview | null] }>()
type WorkflowPage = 'auto' | 'products' | 'recommendations'
type AutoLayoutPanel = { selectModule: (module: OfficeModuleTemplate, size?: [number, number]) => void }
const activePage = ref<WorkflowPage>('auto')
watch(activePage, () => store.cancelFurniturePlacement())
watch(schemeStep, step => { if (step === 'select') store.cancelFurniturePlacement() })
const inStyleView = computed(() => activePage.value === 'recommendations'
  || (activePage.value === 'products' && !!props.openSelection && schemeStep.value === 'select' && schemeSource.value === 'style'))
function openFurniture(id: string, fromGroup: boolean) {
  if (!store.designZoneId || !store.furnitureForZone(store.designZoneId).some(item => item.id === id)) return
  if (fromGroup && !inStyleView.value) return
  selectedId.value = id
  if (!inStyleView.value) {
    activePage.value = 'products'
    if (props.openSelection) schemeStep.value = 'layout'
  }
  collapsed.value = false
}
defineExpose({ openFurniture, selectModule })
const collapsed = ref(false), autoLayout = ref<AutoLayoutPanel | null>(null), actionMessage = ref('')
const stepMessage = ref('')
const pages = computed<Array<{ id: WorkflowPage; label: string; testId: string }>>(() => props.openSelection
  ? [
      { id: 'auto', label: '自动布局', testId: 'tab-auto-layout' },
      { id: 'products', label: '手动布局', testId: 'tab-product-selection' },
    ]
  : [
      { id: 'auto', label: '自动布局', testId: 'tab-auto-layout' },
      { id: 'products', label: '产品选型', testId: 'tab-product-selection' },
      { id: 'recommendations', label: '款式推荐', testId: 'tab-style-recommendation' },
    ])
const categories = [
  { id: 'workstation', label: '办公桌椅', moduleId: 'desk-straight' },
  { id: 'sofa', label: '沙发茶几', moduleId: 'sofa-double' },
  { id: 'meeting', label: '小型会议', moduleId: 'table-conference-rect' },
  { id: 'tea', label: '茶桌茶椅', moduleId: 'coffee-round' },
  { id: 'dining', label: '餐厅桌椅', moduleId: 'table-meeting-round' },
  { id: 'entry', label: '玄关模块', moduleId: 'cabinet-low' },
  { id: 'leisure', label: '娱乐家具', moduleId: 'chair-lounge' },
  { id: 'bar', label: '厨房吧台', moduleId: 'counter-straight' },
  { id: 'lounge', label: '休闲会客', moduleId: 'sofa-triple' },
]
// 进入排版默认不选中任何功能模块，由用户按需点选，避免未操作就生成办公桌椅预览。
const selectedCategories = ref<string[]>([]), selectedCatalogId = ref('')
const automaticModuleId = ref('')
const isSingleModule = computed(() => selectedCategories.value.length === 1)
watch([activePage, isSingleModule], () => emit('preview', null))
function forwardPreview(single: boolean, preview: LayoutPreview | null) {
  if (activePage.value === 'auto' && isSingleModule.value === single) emit('preview', preview)
}
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const hasLayout = computed(() => zone.value ? store.furnitureForZone(zone.value.id).length > 0 : false)
const layoutConfirmed = computed(() => zone.value ? store.layoutConfirmedForZone(zone.value.id) : false)
const stepMessages = {
  needLayout: '请先完成第 1 步排版：摆放并确认当前家具',
  invalidated: '排版已变更或失效，请重新确认第 1 步排版',
} as const
/** 排版失效（取消确认、修改尺寸、清空家具）或切回手动布局页签时，不得沿用残留的选品步骤。 */
function ensureSelectableStep() {
  if (!props.openSelection || schemeStep.value !== 'select' || layoutConfirmed.value) return
  schemeStep.value = 'layout'
  stepMessage.value = stepMessages.invalidated
}
watch(layoutConfirmed, () => ensureSelectableStep())
const showSchemeSources = computed(() => activePage.value === 'products' && !!props.openSelection
  && schemeStep.value === 'select' && schemeSource.value !== 'style')
function openSelectStep() {
  if (!layoutConfirmed.value) {
    stepMessage.value = stepMessages.needLayout
    return
  }
  stepMessage.value = ''
  schemeStep.value = 'select'
}
function backToLayoutStep() {
  schemeStep.value = 'layout'
  stepMessage.value = ''
}
function onEditorConfirmed() {
  if (props.openSelection) {
    stepMessage.value = ''
    activePage.value = 'products'
    schemeStep.value = 'select'
  } else {
    activePage.value = 'recommendations'
  }
}
const zoneType = computed({
  get: () => zone.value?.zoneType || 'OTHER',
  set: (value: ZoneObject['zoneType']) => {
    if (zone.value && value !== zone.value.zoneType) store.updateZoneType(zone.value.id, value)
  },
})
watch([() => store.designZoneId, () => props.openSelection], ([zoneId, openSelection]) => {
  activePage.value = openSelection && zoneId ? 'products' : 'auto'
  schemeStep.value = openSelection && zoneId && store.layoutConfirmedForZone(zoneId) ? 'select' : 'layout'
  stepMessage.value = ''
  selectedCategories.value = []
  selectedCatalogId.value = ''
  automaticModuleId.value = ''
}, { immediate: true })
function selectCategory(id: string) {
  selectedCategories.value = selectedCategories.value.includes(id) ? selectedCategories.value.filter(item => item !== id) : [...selectedCategories.value, id]
  const category = categories.find(item => item.id === id)
  const module = category ? furnitureById.get(category.moduleId) : null
  if (module) {
    automaticModuleId.value = module.id
    if (selectedCategories.value.length === 1) nextTick(() => autoLayout.value?.selectModule(module))
  }
}
function selectModule(module: OfficeModuleTemplate, size?: [number, number]) {
  automaticModuleId.value = module.id
  selectedCategories.value = [module.category === '会议与洽谈' ? 'meeting' : module.category === '接待休闲' ? 'sofa' : module.category === '前台' ? 'bar' : module.category === '收纳' ? 'entry' : 'workstation']
  activePage.value = 'auto'
  collapsed.value = false
  nextTick(() => autoLayout.value?.selectModule(module, size))
}
/** 页签切换保留组合品类选择，已有家具的尺寸重算可显式打开单模块排版。 */
function openPage(page: WorkflowPage) {
  activePage.value = page
  if (page === 'products') ensureSelectableStep()
}
function confirmAndRecommend() {
  if (!zone.value) return
  if (props.currentPreview?.zoneId === zone.value.id && props.currentPreview.furniture.length) {
    actionMessage.value = '当前预览尚未应用，请先应用当前预览，再确认排版'
    return
  }
  const problem = store.layoutConfirmProblem(zone.value.id)
  if (problem) { actionMessage.value = problem; return }
  if (store.confirmLayout(zone.value.id) === false) { actionMessage.value = '当前家具存在越界、重叠或约束冲突，请调整后确认'; return }
  actionMessage.value = ''
  // 与手动布局共用确认后跳转；按钮语义为进入款式推荐，选品步骤直接选中款式来源
  onEditorConfirmed()
  if (props.openSelection) schemeSource.value = 'style'
}
async function clearAutomaticLayout() {
  const zoneId = zone.value?.id
  if (!zoneId || !await guard.gateFurnitureEdit(zoneId) || zone.value?.id !== zoneId) return
  store.clearFurniture(zoneId)
  store.unconfirmLayout(zoneId)
  selectedCategories.value = []
  selectedCatalogId.value = ''
  automaticModuleId.value = ''
  selectedId.value = null
  actionMessage.value = ''
  emit('preview', null)
}
</script>

<template>
  <aside :class="['flex flex-none flex-col overflow-hidden border-y border-r border-line bg-white', collapsed ? 'w-12' : 'w-[360px]']" data-testid="design-workflow-sidebar">
    <div v-show="!collapsed" class="flex-none border-b border-line px-3 py-2.5">
      <div class="mb-2 flex items-center justify-between gap-2">
        <button class="inline-flex items-center gap-1 text-[11px] text-muted hover:text-[#3f7f52]" @click="store.setCanvasMode('overview')">
          <AppIcon name="arrowLeft" size="3.5" />
          <span>返回空间总览</span>
        </button>
        <span class="min-w-0 flex-1 truncate text-right text-xs font-semibold text-[#4f493f]" :title="zone?.name">{{ zone?.name || '未选择空间' }}</span>
        <button class="flex-none p-0.5 text-muted hover:bg-accent-tint" title="收起侧边栏" @click="collapsed = true"><AppIcon name="arrowRight" size="3.5" /></button>
      </div>
      <div :class="['grid gap-1', pages.length === 2 ? 'grid-cols-2' : 'grid-cols-3']" role="tablist" aria-label="布局选品页面">
        <button
          v-for="page in pages"
          :key="page.id"
          type="button"
          role="tab"
          :data-testid="page.testId"
          :aria-selected="activePage === page.id"
          :class="['rounded-none px-2 py-1.5 text-[11px] font-medium transition', activePage === page.id ? 'bg-accent text-white' : 'bg-bg text-[#6f776a] hover:bg-[#e8eee1']"
          @click="openPage(page.id)"
        >{{ page.label }}</button>
      </div>
    </div>

    <template v-if="activePage === 'auto' && zone">
      <div v-show="!collapsed" class="flex-none border-b border-line bg-bg px-3 py-2">
        <div class="flex items-center justify-between gap-2">
          <label class="flex min-w-0 items-center gap-2 text-[11px] text-[#596252]">
            <span class="flex-none font-semibold">房间类型</span>
            <select v-model="zoneType" aria-label="布局房间类型" title="采用识别初步判断；修改后重新核验当前排版" class="min-w-0 rounded-none border border-line bg-white px-2 py-1 text-[11px] text-accent-ink">
              <option v-for="[value, label] in ZONE_TYPES" :key="value" :value="value">{{ label }}</option>
            </select>
          </label>
          <span class="flex-none text-[9px] text-muted"><span>尺寸（毫米）</span> {{ Math.round(zone.w) }} × {{ Math.round(zone.h) }}</span>
        </div>
      </div>

      <div v-show="!collapsed" class="flex-none border-b border-line px-3 py-2.5">
        <div class="flex items-center justify-between">
          <h3 class="text-[11px] font-semibold text-[#56614f]">功能模块</h3>
          <span class="text-[9px] text-muted">可多选 · 不限制后续选品</span>
        </div>
        <div class="mt-2 grid grid-cols-3 gap-1.5" data-testid="functional-categories">
          <button
            v-for="category in categories"
            :key="category.id"
            type="button"
            :data-testid="'functional-category-' + category.id"
            :aria-pressed="selectedCategories.includes(category.id)"
            :class="['rounded-none px-1.5 py-1.5 text-[10px]', selectedCategories.includes(category.id) ? 'bg-accent text-white' : 'bg-bg text-[#687260] hover:bg-accent-tint']"
            @click="selectCategory(category.id)"
          >{{ category.label }}</button>
        </div>
        <p class="mt-1 text-[9px] text-muted">多选后按组合生成，全部家具均可在产品选型中继续调整。</p>
      </div>

    </template>

    <div v-if="activePage === 'products' && openSelection" v-show="!collapsed" class="flex-none border-b border-line px-3 py-2">
      <div class="grid grid-cols-2 gap-1" aria-label="手动布局步骤">
        <button
          type="button"
          data-testid="scheme-step-layout"
          :aria-pressed="schemeStep === 'layout'"
          :class="['rounded-none px-2 py-1.5 text-left text-[11px] font-medium transition', schemeStep === 'layout' ? 'bg-accent text-white' : 'bg-bg text-[#6f776a] hover:bg-[#e8eee1]']"
          @click="backToLayoutStep"
        >
          ① 排版
          <span class="block text-[9px] font-normal opacity-80">{{ layoutConfirmed ? '已确认 · 可修改' : '摆放并确认家具' }}</span>
        </button>
        <button
          type="button"
          data-testid="scheme-step-select"
          :aria-pressed="schemeStep === 'select'"
          :aria-disabled="!layoutConfirmed"
          :class="['rounded-none px-2 py-1.5 text-left text-[11px] font-medium transition', schemeStep === 'select' ? 'bg-accent text-white' : 'bg-bg text-[#6f776a] hover:bg-[#e8eee1]', !layoutConfirmed ? 'opacity-50' : '']"
          @click="openSelectStep"
        >
          ② 选品
          <span class="block text-[9px] font-normal opacity-80">{{ layoutConfirmed ? '选品库 / 收藏 / 款式推荐' : '先完成排版' }}</span>
        </button>
      </div>
      <p v-if="stepMessage" role="status" class="mt-1.5 text-[10px] leading-relaxed text-[#a65e4c]">{{ stepMessage }}</p>
    </div>

    <slot v-if="!collapsed && activePage === 'products' && openSelection" name="scheme-tools" />
    <div v-show="!collapsed" class="flex min-h-0 flex-1 flex-col">
      <OfficeCanvasMixedAutoLayoutPanel v-if="activePage === 'auto' && !isSingleModule" v-model:reference-editing="referenceEditing" :category-ids="selectedCategories" :current-preview="currentPreview" @preview="forwardPreview(false, $event)" />
      <OfficeCanvasDesignLayoutSidebar v-else-if="activePage === 'auto'" ref="autoLayout" embedded :module-id="automaticModuleId" :current-preview="currentPreview" @module-change="automaticModuleId = $event" @preview="forwardPreview(true, $event)" />
      <OfficeCanvasDesignSidebar v-else-if="inStyleView" v-model:selected-id="selectedId" :allowed-rspu-ids="allowedRspuIds" :show-floor-summary="!openSelection" />
      <slot v-else-if="showSchemeSources" name="scheme-content" />
      <OfficeCanvasProductLayoutEditor v-else-if="activePage === 'products'" v-model:selected-id="selectedId" v-model:selected-catalog-id="selectedCatalogId" @confirmed="onEditorConfirmed" @select-module="selectModule" />
      <OfficeCanvasDesignSidebar v-else v-model:selected-id="selectedId" :allowed-rspu-ids="allowedRspuIds" :show-floor-summary="!openSelection" />
    </div>
    <div v-if="activePage === 'auto' && hasLayout && !referenceEditing" v-show="!collapsed" class="flex-none border-t border-line bg-bg px-3 py-2.5" data-testid="auto-layout-next-actions">
      <p class="mb-2 text-[9px] leading-relaxed text-muted">可直接确认并推荐款式，也可进入产品选型手动调整，无需按固定顺序操作。</p>
      <div class="grid grid-cols-2 gap-1.5">
        <button data-testid="auto-manual-layout" class="rounded-none border border-line bg-white px-2 py-2 text-[10px] font-semibold text-[#596252]" @click="activePage = 'products'; if (openSelection) schemeStep = 'layout'">产品选型 · 手动调整</button>
        <button data-testid="auto-confirm-recommend" class="rounded-none bg-accent px-2 py-2 text-[10px] font-semibold text-white" @click="confirmAndRecommend">确认排版并进入款式推荐</button>
      </div>
      <button data-testid="auto-clear-layout" title="清空当前空间家具，并取消全部已选功能模块" class="mt-1.5 w-full rounded-none border border-line bg-white px-3 py-1.5 text-[10px] text-muted hover:text-[#a65e4c]" @click="clearAutomaticLayout">清空排版</button>
      <p v-if="actionMessage" role="status" class="mt-1.5 text-[10px] leading-relaxed text-[#a65e4c]">{{ actionMessage }}</p>
    </div>
    <div v-if="collapsed" class="flex h-full flex-col items-center py-3">
      <button class="p-1.5 text-muted hover:bg-accent-tint" title="展开侧边栏" @click="collapsed = false"><AppIcon name="arrowLeft" size="5" /></button>
      <span class="mt-3 text-[10px] text-muted" style="writing-mode: vertical-rl">布局选品</span>
    </div>
  </aside>
</template>
