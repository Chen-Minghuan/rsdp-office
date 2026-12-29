<script setup lang="ts">
import type { LayoutPreview, LayoutReferenceEditing } from '~/types/layoutPlanning'
import type { OfficeModuleTemplate } from '~/types/officeModule'
import { furnitureById } from '~/utils/manualFurniture'
import { isCanvasSyncUnsaved, productCanvasEntryBlocker, productCanvasRouteQuery } from '~/utils/productCanvas'

const store = useOfficeStore()
const guard = useRecognitionGuard()
const router = useRouter()
const route = useRoute()
const workspace = useWorkspaceStore()

function enterProductCanvas() {
  const floorId = workspace.currentFloorId || store.workspaceId
  const zoneId = store.designZoneId || ''
  if (!floorId || !zoneId) { stepMessage.value = '请先进入有效的空间后再进入产品画布'; return }
  const blocker = productCanvasEntryBlocker({
    zone: store.zones.find(zone => zone.id === zoneId),
    furniture: store.furnitureForZone(zoneId),
    unsaved: isCanvasSyncUnsaved(store),
  })
  if (blocker) { stepMessage.value = blocker.message; return }
  stepMessage.value = ''
  void router.push({ path: '/product-canvas', query: productCanvasRouteQuery({
    projectId: workspace.currentProjectId || undefined,
    floorId,
    zoneId,
  }) })
}

/** 侧边栏可横向拖动调宽：上限为当前页面横向宽度的一半。 */
const ASIDE_MIN_WIDTH = 240
const ASIDE_NARROW_BREAKPOINT = 1100
const asideRef = ref<HTMLElement | null>(null)
const collapsed = ref(false)
const asideWidth = ref<number | null>(null)
const resizingAside = ref(false)
const windowWidth = ref(0)
const canResizeAside = computed(() => !collapsed.value && windowWidth.value > ASIDE_NARROW_BREAKPOINT)
let asideResizeStart: {
  pointerId: number
  handle: HTMLElement
  startX: number
  startWidth: number
  cursor: string
  userSelect: string
} | null = null
function asideWidthLimit() {
  return Math.max(ASIDE_MIN_WIDTH, Math.floor((windowWidth.value || window.innerWidth) / 2))
}
function clampAsideWidth(width: number) {
  return Math.min(asideWidthLimit(), Math.max(ASIDE_MIN_WIDTH, Math.round(width)))
}
const asideStyle = computed(() => asideWidth.value && canResizeAside.value
  ? { width: `${asideWidth.value}px` }
  : undefined)
function startAsideResize(event: PointerEvent) {
  const handle = event.currentTarget
  if (event.button !== 0 || !canResizeAside.value || !asideRef.value || asideResizeStart || !(handle instanceof HTMLElement)) return
  event.preventDefault()
  handle.setPointerCapture(event.pointerId)
  asideResizeStart = {
    pointerId: event.pointerId,
    handle,
    startX: event.clientX,
    startWidth: asideRef.value.getBoundingClientRect().width,
    cursor: document.body.style.cursor,
    userSelect: document.body.style.userSelect,
  }
  resizingAside.value = true
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}
function moveAsideResize(event: PointerEvent) {
  if (!asideResizeStart || event.pointerId !== asideResizeStart.pointerId) return
  asideWidth.value = clampAsideWidth(asideResizeStart.startWidth + asideResizeStart.startX - event.clientX)
}
function endAsideResize(event: PointerEvent) {
  if (event.pointerId === asideResizeStart?.pointerId) stopAsideResize()
}
function stopAsideResize() {
  const start = asideResizeStart
  if (!start) return
  asideResizeStart = null
  resizingAside.value = false
  document.body.style.cursor = start.cursor
  document.body.style.userSelect = start.userSelect
  if (start.handle.hasPointerCapture(start.pointerId)) start.handle.releasePointerCapture(start.pointerId)
}
function onAsideResizerKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 48 : 16
  const current = asideWidth.value ?? asideRef.value?.getBoundingClientRect().width ?? 0
  if (event.key === 'ArrowLeft') asideWidth.value = clampAsideWidth(current + step)
  else if (event.key === 'ArrowRight') asideWidth.value = clampAsideWidth(current - step)
  else return
  event.preventDefault()
}
function onWindowResize() {
  windowWidth.value = window.innerWidth
  if (asideWidth.value) asideWidth.value = clampAsideWidth(asideWidth.value)
}
watch(canResizeAside, available => {
  if (!available) stopAsideResize()
}, { flush: 'sync' })
onMounted(() => {
  windowWidth.value = window.innerWidth
  window.addEventListener('resize', onWindowResize)
  window.addEventListener('blur', stopAsideResize)
})
onBeforeUnmount(() => {
  stopAsideResize()
  window.removeEventListener('resize', onWindowResize)
  window.removeEventListener('blur', stopAsideResize)
})
const selectedId = defineModel<string | null>('selectedId')
const schemeSource = defineModel<'project' | 'favorites' | 'style'>('schemeSource', { default: 'project' })
const schemeStep = defineModel<'layout' | 'select'>('schemeStep', { default: 'layout' })
const referenceEditing = defineModel<LayoutReferenceEditing | null>('referenceEditing', { required: true })
/** 画布上实时（可能已被用户拖动调整）的排版预览，应用时以它为准。 */
const props = defineProps<{ currentPreview?: LayoutPreview | null; openSelection?: boolean; allowedRspuIds?: string[]; readOnly?: boolean }>()
const emit = defineEmits<{ preview: [value: LayoutPreview | null] }>()
const isReadOnly = computed(() => !!props.readOnly || !store.canEditCurrentFloor)
type WorkflowPage = 'auto' | 'products' | 'recommendations'
type AutoLayoutPanel = { selectModule: (module: OfficeModuleTemplate, size?: [number, number]) => void }
const activePage = ref<WorkflowPage>('auto')
/** 方案一：右侧栏切换到仅显示规则排版的子视图。 */
const ruleMode = ref(false)
watch(activePage, (page) => {
  store.cancelFurniturePlacement()
  if (page !== 'auto') ruleMode.value = false
})
watch(schemeStep, step => {
  if (step === 'select') {
    store.cancelFurniturePlacement()
    ruleMode.value = false
  }
})
function openRuleLayout() {
  store.cancelFurniturePlacement()
  store.cancelChannelPlacement()
  referenceEditing.value = null
  ruleMode.value = true
}
function closeRuleLayout() {
  ruleMode.value = false
}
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
function openManualLayout() {
  activePage.value = 'products'
  if (props.openSelection) schemeStep.value = 'layout'
  collapsed.value = false
}
defineExpose({ openFurniture, openManualLayout, selectModule, prepareProductReplace: autoConfirmForReplace })
const autoLayout = ref<AutoLayoutPanel | null>(null), actionMessage = ref('')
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
watch([activePage, isSingleModule, ruleMode], () => emit('preview', null))
function forwardPreview(single: boolean, preview: LayoutPreview | null) {
  if (activePage.value === 'auto' && !ruleMode.value && isSingleModule.value === single) emit('preview', preview)
}
function forwardRulePreview(preview: LayoutPreview | null) {
  if (activePage.value === 'auto' && ruleMode.value) emit('preview', preview)
}
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const hasLayout = computed(() => zone.value ? store.furnitureForZone(zone.value.id).length > 0 : false)
const layoutConfirmed = computed(() => zone.value ? store.layoutConfirmedForZone(zone.value.id) : false)
const hasPendingPreview = computed(() => !!zone.value && props.currentPreview?.zoneId === zone.value.id && props.currentPreview.furniture.length > 0)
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
watch([() => store.designZoneId, () => props.openSelection], ([zoneId, openSelection]) => {
  activePage.value = 'auto'
  ruleMode.value = false
  schemeStep.value = openSelection && zoneId && store.layoutConfirmedForZone(zoneId) ? 'select' : 'layout'
  actionMessage.value = ''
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
/** 自动确认当前画布排版并进入手动布局②选品 + 款式推荐；供自动确认按钮和画布产品替换菜单共用。 */
function autoConfirmForReplace() {
  if (isReadOnly.value || !zone.value) return false
  const fail = (text: string) => {
    actionMessage.value = text
    if (activePage.value === 'products' && props.openSelection) stepMessage.value = text
    return false
  }
  if (hasPendingPreview.value) return fail('当前预览尚未应用，请先应用当前预览，再确认排版')
  const problem = store.layoutConfirmProblem(zone.value.id)
  if (problem) return fail(problem)
  if (!layoutConfirmed.value && store.confirmLayout(zone.value.id) === false) {
    return fail('当前家具存在越界、重叠或约束冲突，请调整后确认')
  }
  actionMessage.value = ''
  stepMessage.value = ''
  // 与手动布局共用确认后跳转；按钮语义为进入款式推荐，选品步骤直接选中款式来源
  onEditorConfirmed()
  if (props.openSelection) schemeSource.value = 'style'
  collapsed.value = false
  return true
}
function confirmAndRecommend() {
  autoConfirmForReplace()
}
async function clearAutomaticLayout() {
  if (isReadOnly.value) return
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
  <aside ref="asideRef" :style="asideStyle" :class="['relative flex flex-none flex-col overflow-hidden border-y border-r border-line bg-white', collapsed ? 'w-12' : 'w-[360px]', resizingAside ? 'resizing-aside' : '']" data-testid="design-workflow-sidebar">
    <div
      v-if="canResizeAside"
      class="aside-resizer"
      :class="{ resizing: resizingAside }"
      role="separator"
      aria-orientation="vertical"
      aria-label="拖动调整侧边栏宽度"
      :aria-valuemin="ASIDE_MIN_WIDTH"
      :aria-valuemax="asideWidthLimit()"
      :aria-valuenow="asideWidth ?? undefined"
      tabindex="0"
      @pointerdown="startAsideResize"
      @pointermove="moveAsideResize"
      @pointerup="endAsideResize"
      @pointercancel="endAsideResize"
      @lostpointercapture="endAsideResize"
      @keydown="onAsideResizerKeydown"
    />
    <div v-show="!collapsed" class="flex-none border-b border-line px-3 py-2.5">
      <div class="mb-2 flex items-center justify-between gap-2">
        <button v-if="!openSelection" type="button" class="inline-flex items-center gap-1 text-[11px] text-muted hover:text-[#3f7f52]" @click="store.setCanvasMode('overview')">
          <AppIcon name="arrowLeft" size="3.5" />
          <span>返回空间总览</span>
        </button>
        <span v-if="!openSelection" class="min-w-0 flex-1 truncate text-right text-xs font-semibold text-[#4f493f]" :title="zone?.name">{{ zone?.name || '未选择空间' }}</span>
        <button class="ml-auto flex-none p-0.5 text-muted hover:bg-accent-tint" title="收起侧边栏" @click="collapsed = true"><AppIcon name="arrowRight" size="3.5" /></button>
      </div>
      <slot name="room-scheme" />
      <div :class="['grid gap-1', pages.length === 2 ? 'grid-cols-2' : pages.length === 4 ? 'grid-cols-4' : 'grid-cols-3']" role="tablist" aria-label="布局选品页面">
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

    <template v-if="activePage === 'auto' && zone && !ruleMode">
      <div v-show="!collapsed" class="flex-none border-b border-line px-3 py-2.5">
        <div class="flex items-center justify-between">
          <h3 class="text-[12px] font-semibold text-accent-ink">方案一：根据规则排版</h3>
        </div>
        <button
          type="button"
          data-testid="open-rule-layout"
          class="mt-2 w-full border border-accent bg-accent px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-ink disabled:opacity-50"
          @click="openRuleLayout"
        >打开规则排版</button>
        <details class="mt-3 text-xs" data-testid="mixed-category-options">
          <summary class="cursor-pointer font-medium">组合排版</summary>
          <div class="mt-2 grid grid-cols-2 gap-2" aria-label="组合排版家具类型">
            <label v-for="category in categories" :key="category.id" class="flex items-center gap-1.5">
              <input type="checkbox" :data-testid="'functional-category-' + category.id"
                :checked="selectedCategories.includes(category.id)" :disabled="isReadOnly" @change="selectCategory(category.id)">
              {{ category.label }}
            </label>
          </div>
        </details>
      </div>
    </template>

    <div v-if="activePage === 'auto' && zone && !ruleMode && !collapsed" class="h-0.5 flex-none bg-accent" data-testid="auto-layout-divider" aria-hidden="true" />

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
          <span class="flex items-center justify-between gap-1">
            <span>② 选品</span>
            <span class="inline-flex items-center gap-0.5 whitespace-nowrap text-[9px] font-normal" data-testid="selected-product-legend" title="家具中心紫色勾表示该家具已选品"><span class="text-accent" aria-hidden="true">✓</span> 已选品</span>
          </span>
          <span class="block text-[9px] font-normal opacity-80">{{ layoutConfirmed ? '选品库 / 收藏 / 款式推荐' : '先完成排版' }}</span>
        </button>
      </div>
      <p v-if="stepMessage" role="status" class="mt-1.5 text-[10px] leading-relaxed text-[#a65e4c]">{{ stepMessage }}</p>
    </div>

    <slot v-if="!collapsed && activePage === 'products' && openSelection" name="scheme-tools" />
    <div v-show="!collapsed" class="flex min-h-0 flex-1 flex-col">
      <OfficeCanvasAutoLayoutRulePanel v-if="activePage === 'auto' && ruleMode" :current-preview="currentPreview" :read-only="isReadOnly" closable @preview="forwardRulePreview" @close="closeRuleLayout" />
      <OfficeCanvasMixedAutoLayoutPanel v-else-if="activePage === 'auto' && !isSingleModule" v-model:reference-editing="referenceEditing" :category-ids="selectedCategories" :current-preview="currentPreview" :read-only="isReadOnly" @preview="forwardPreview(false, $event)" />
      <OfficeCanvasDesignLayoutSidebar v-else-if="activePage === 'auto'" ref="autoLayout" embedded :module-id="automaticModuleId" :current-preview="currentPreview" :read-only="isReadOnly" @module-change="automaticModuleId = $event" @preview="forwardPreview(true, $event)" />
      <OfficeCanvasDesignSidebar v-else-if="inStyleView" v-model:selected-id="selectedId" :allowed-rspu-ids="allowedRspuIds" :show-design-summary="!openSelection" />
      <slot v-else-if="showSchemeSources" name="scheme-content" />
      <OfficeCanvasProductLayoutEditor v-else-if="activePage === 'products'" v-model:selected-id="selectedId" v-model:selected-catalog-id="selectedCatalogId" :read-only="isReadOnly" @confirmed="onEditorConfirmed" />
      <OfficeCanvasDesignSidebar v-else v-model:selected-id="selectedId" :allowed-rspu-ids="allowedRspuIds" :show-design-summary="!openSelection" />
    </div>
    <div v-if="activePage === 'products' && openSelection && schemeStep === 'select'" v-show="!collapsed" class="flex-none border-t border-line bg-white px-3 py-2.5" data-testid="design-enter-product-canvas">
      <button type="button" class="enter-product-canvas-button" data-testid="enter-product-canvas" @click="enterProductCanvas">
        <span class="enter-product-canvas-label">进入产品画布</span>
        <span class="enter-product-canvas-arrow" aria-hidden="true">
          <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
        </span>
      </button>
    </div>
    <div v-if="activePage === 'auto' && !ruleMode && hasLayout && !referenceEditing" v-show="!collapsed" class="flex-none space-y-1.5 border-t border-line bg-bg px-3 py-2.5" data-testid="auto-layout-next-actions">
      <button v-if="!isReadOnly && !hasPendingPreview" data-testid="auto-confirm-recommend" class="w-full rounded-none bg-accent px-3 py-2 text-[11px] font-semibold text-white" @click="confirmAndRecommend">{{ layoutConfirmed ? '进入款式推荐' : '确认排版并进入款式推荐' }}</button>
      <div :class="['grid gap-1.5', isReadOnly ? 'grid-cols-1' : 'grid-cols-2']">
        <button data-testid="auto-manual-layout" class="rounded-none border border-line bg-white px-2 py-1.5 text-[10px] font-semibold text-[#596252]" @click="openManualLayout">{{ isReadOnly ? '查看排版' : '手动调整' }}</button>
        <button v-if="!isReadOnly" data-testid="auto-clear-layout" title="清空当前空间家具，并取消全部已选功能模块" class="rounded-none border border-line bg-white px-2 py-1.5 text-[10px] text-muted hover:text-[#a65e4c]" @click="clearAutomaticLayout">清空排版</button>
      </div>
      <p v-if="actionMessage" role="status" class="text-[10px] leading-relaxed text-[#a65e4c]">{{ actionMessage }}</p>
    </div>
    <div v-if="collapsed" class="flex h-full flex-col items-center py-3">
      <button class="p-1.5 text-muted hover:bg-accent-tint" title="展开侧边栏" @click="collapsed = false"><AppIcon name="arrowLeft" size="5" /></button>
      <span class="mt-3 text-[10px] text-muted" style="writing-mode: vertical-rl">布局选品</span>
    </div>
  </aside>
</template>

<style scoped>
.aside-resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 20;
  width: 10px;
  cursor: col-resize;
  touch-action: none;
  background: transparent;
}

.aside-resizer::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 2px;
  width: 3px;
  height: 36px;
  transform: translateY(-50%);
  border-radius: 2px;
  background: #d9d6cd;
  transition: background .15s, height .15s;
}

.aside-resizer:hover::before,
.aside-resizer:focus-visible::before,
.aside-resizer.resizing::before {
  background: var(--color-accent);
  height: 56px;
}

.aside-resizer:focus-visible {
  outline: 2px solid var(--color-accent-line);
  outline-offset: -2px;
}

.resizing-aside {
  user-select: none;
}
</style>
