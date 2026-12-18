<script setup lang="ts">
import type { CustomOfficeModule, OfficeModuleTemplate } from '~/types/officeModule'
import { furnitureCatalogTemplates, furnitureCategories, furnitureCategoryForItem, furnitureTemplateShowsSeat, preferredFurnitureCategory } from '~/utils/manualFurniture'
import { moduleGlyphId } from '~/utils/officeModules'
import { OFFICE_LAYOUT_SPACING } from '~/utils/officeAutoLayout'
import { OFFICE_MODULE_DRAG_TYPE } from '~/utils/officeManualPlacement'

const store = useOfficeStore()
const guard = useRecognitionGuard()
const props = defineProps<{ readOnly?: boolean }>()
const isReadOnly = computed(() => !!props.readOnly || !store.canEditCurrentFloor)
const selectedId = defineModel<string | null>('selectedId')
const emit = defineEmits<{ confirmed: [] }>()
const zone = computed(() => store.zones.find(item => item.id === store.designZoneId) || null)
const items = computed(() => zone.value ? store.furnitureForZone(zone.value.id) : [])
const catalogCategories = computed(() => zone.value?.zoneType === 'MEETING_ROOM' ? ['会议与洽谈', ...furnitureCategories.filter(category => category !== '会议与洽谈')] : furnitureCategories)
const selectedItem = computed(() => items.value.find(item => item.id === selectedId.value) || null)
const catalog = ref<HTMLElement | null>(null)
const manualCatalogTemplates = furnitureCatalogTemplates.filter(template => !furnitureTemplateShowsSeat(template) && !template.manualCatalogHidden)
const preferredCatalogCategory = computed(() => furnitureCategoryForItem(selectedItem.value) || preferredFurnitureCategory(zone.value))
watch([() => zone.value?.id, preferredCatalogCategory], ([, category]) => {
  nextTick(() => {
    catalog.value?.querySelectorAll<HTMLDetailsElement>('[data-catalog-category]').forEach(group => {
      const open = group.dataset.catalogCategory === category
      group.toggleAttribute('open', open)
      if (open) group.scrollIntoView({ block: 'nearest' })
    })
  })
}, { immediate: true, flush: 'post' })
const confirmed = computed(() => zone.value ? store.layoutConfirmedForZone(zone.value.id) : false)
const confirmProblem = computed(() => zone.value && items.value.length && !confirmed.value ? store.layoutConfirmProblem(zone.value.id) : null)
const message = ref('')
const showModuleDialog = ref(false), editingModule = ref<CustomOfficeModule | null>(null)
const lastDeletedModule = ref<CustomOfficeModule | null>(null)
const selectedCatalogId = defineModel<string>('selectedCatalogId', { default: '' })

async function clearLayout() {
  if (isReadOnly.value) return
  const zoneId = zone.value?.id
  if (!zoneId || !await guard.gateFurnitureEdit(zoneId) || zone.value?.id !== zoneId) return
  store.clearFurniture(zoneId)
  store.unconfirmLayout(zoneId)
  selectedId.value = null
  message.value = '已清空当前空间排版，可撤销'
}
async function addModule(module: OfficeModuleTemplate) {
  if (isReadOnly.value) return
  const zoneId = zone.value?.id
  if (!zoneId) return
  const tasks = useLayoutReferenceStore()
  tasks.ensureHydrated()
  if (tasks.runningTasksFor(zoneId).length && !await guard.gateFurnitureEdit(zoneId)) return
  if (zone.value?.id !== zoneId) return
  selectedCatalogId.value = module.id
  selectedId.value = null
  const started = store.beginFurniturePlacement(zoneId, module.id, module.widthMm, module.depthMm, { ...OFFICE_LAYOUT_SPACING })
  message.value = started ? '' : (store.layoutEntryBlocker || '模块尺寸或间距无效，无法摆放')
}
function startModuleDrag(module: OfficeModuleTemplate, event: DragEvent) {
  if (isReadOnly.value) { event.preventDefault(); return }
  if (!zone.value || !event.dataTransfer) return
  const tasks = useLayoutReferenceStore()
  tasks.ensureHydrated()
  const needsConfirmation = tasks.runningTasksFor(zone.value.id).length > 0
  void addModule(module)
  if (needsConfirmation) { event.preventDefault(); return }
  if (store.furniturePlacement?.template.id !== module.id) { event.preventDefault(); return }
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(OFFICE_MODULE_DRAG_TYPE, module.id)
}
function endModuleDrag(module: OfficeModuleTemplate, event: DragEvent) {
  if (event.dataTransfer?.dropEffect === 'copy') return
  if (store.furniturePlacement?.template.id === module.id) store.cancelFurniturePlacement()
}
function openModuleDialog(module: CustomOfficeModule | null = null) {
  if (isReadOnly.value) return
  store.cancelFurniturePlacement()
  editingModule.value = module
  showModuleDialog.value = true
}
function moduleSaved(module: CustomOfficeModule) {
  showModuleDialog.value = false
  selectedCatalogId.value = module.id
}
function removeModule(module: CustomOfficeModule) {
  if (isReadOnly.value) return
  if (!store.removeCustomModule(module.id)) return
  lastDeletedModule.value = { ...module }
  message.value = '已删除目录模块，已放置家具保留'
}
function undoModuleDeletion() {
  if (isReadOnly.value) return
  const module = lastDeletedModule.value
  if (!module) return
  if (!store.restoreCustomModule(module)) { message.value = '目录已有同名模块，无法恢复，请先修改名称'; return }
  lastDeletedModule.value = null
  addModule(module)
}
function confirmLayout() {
  if (isReadOnly.value) return
  if (!zone.value) return
  const problem = store.layoutConfirmProblem(zone.value.id)
  if (problem) { message.value = problem; return }
  if (store.confirmLayout(zone.value.id) === false) { message.value = '当前家具存在越界、重叠或约束冲突，请调整后确认'; return }
  emit('confirmed')
}
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" data-testid="product-layout-editor">
    <OfficeCanvasCustomModuleDialog
      v-if="showModuleDialog"
      :module="editingModule"
      :source-id="editingModule ? moduleGlyphId(editingModule) : 'desk-straight'"
      :width-mm="editingModule?.widthMm || 1200"
      :depth-mm="editingModule?.depthMm || 600"
      @close="showModuleDialog = false"
      @saved="moduleSaved"
    />
    <div class="flex-none border-b border-line px-3 py-2.5">
      <div class="flex items-center justify-between">
        <h2 class="text-xs font-semibold text-[#42533d]">产品选型 · 手动排版</h2>
        <span class="text-[10px] text-muted"><b data-testid="current-furniture-count">{{ items.length }}</b> 件 · {{ confirmed ? '已确认' : '待确认' }}</span>
      </div>
      <p class="mt-1 text-[10px] text-muted">在画布中拖动家具调整位置；右键可调整尺寸，选中后可旋转或删除。</p>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <div v-if="!items.length" class="px-4 py-8 text-center">
        <AppIcon name="cube" size="8" class="mx-auto mb-3 text-[#c9d3c1]" />
        <h3 class="text-xs font-semibold text-[#56614f]">从手动排版开始</h3>
        <p class="mt-2 text-[11px] leading-relaxed text-muted">点击下方图例后移动到画布点击放置，也可直接把图例拖拽到画布中。</p>
      </div>

      <section ref="catalog" class="px-3 py-2.5" data-testid="unit-module-catalog">
        <div class="mb-2 flex items-center justify-between">
          <h3 class="text-[11px] font-semibold text-[#56614f]">家具图例</h3>
          <span class="text-[9px] text-muted">全部品类均可选择</span>
        </div>
        <p class="mb-2 text-[9px] leading-relaxed text-muted">点击图例后在画布点击放置，或直接把图例拖到画布中。</p>
        <button v-if="!isReadOnly" class="mb-2 w-full border border-dashed border-[#a8c99a] px-3 py-2 text-[11px] text-[#4d713d]" @click="openModuleDialog()">＋ 新增单位模块</button>
        <div v-if="lastDeletedModule" role="status" class="mb-2 flex items-center justify-between gap-2 text-[10px] text-muted"><span>已删除 {{ lastDeletedModule.name }}</span><button class="flex-none text-[#4d713d] underline" @click="undoModuleDeletion">撤销删除目录模块</button></div>
        <details v-if="store.customModules.length" open class="mb-1.5">
          <summary class="cursor-pointer py-1.5 text-[11px] text-[#5b5751]">我的模块 · 本机 {{ store.customModules.length }} 款</summary>
          <div class="grid grid-cols-3 gap-1.5">
            <div v-for="module in store.customModules" :key="module.id" class="min-w-0 border border-line bg-white">
              <button
                :data-module-id="module.id"
                :aria-label="module.name"
                :aria-pressed="selectedCatalogId === module.id"
                :title="isReadOnly ? `${module.name}（只读模式不可放置）` : `${module.name}：点击后移动到画布放置，或拖拽到画布`"
                :draggable="!isReadOnly"
                :disabled="isReadOnly"
                :class="['w-full p-1.5 text-left', isReadOnly ? 'cursor-not-allowed opacity-70' : 'cursor-grab hover:bg-[#f5f9f1] active:cursor-grabbing']"
                @click="addModule(module)"
                @dragstart="startModuleDrag(module, $event)"
                @dragend="endModuleDrag(module, $event)"
              >
                <span class="block h-9 pointer-events-none"><OfficeCanvasFurniturePreview :template-id="module.glyphTemplateId" :width-mm="module.widthMm" :depth-mm="module.depthMm" thumbnail /></span>
                <span class="block truncate text-[10px] font-medium">{{ module.name }}</span>
                <span class="block mt-0.5 text-[8px] text-muted">{{ module.widthMm }}×{{ module.depthMm }}</span>
              </button>
              <div v-if="!isReadOnly" class="flex border-t border-line text-[9px]"><button class="flex-1 py-1" :aria-label="'编辑模块 ' + module.name" @click="openModuleDialog(module)">编辑</button><button class="flex-1 py-1 text-muted" :aria-label="'删除目录模块 ' + module.name" @click="removeModule(module)">删除</button></div>
            </div>
          </div>
        </details>
        <p v-if="store.furniturePlacement" class="mb-2 bg-[#eef8e7] px-2 py-1.5 text-[10px] text-[#4d713d]">正在摆放：移动到画布点击放置，空格旋转，Esc 或右键结束。</p>
        <details v-for="category in catalogCategories" :key="category" :data-catalog-category="category" class="mb-1.5">
          <summary class="cursor-pointer py-1.5 text-[11px] text-[#5b5751]">{{ category }} <span class="text-muted">{{ manualCatalogTemplates.filter(module => module.category === category).length }} 款</span></summary>
          <div class="grid grid-cols-3 gap-1.5">
            <div v-for="module in manualCatalogTemplates.filter(module => module.category === category)" :key="module.id" class="min-w-0 border border-line bg-white">
              <button
                type="button"
                :data-module-id="module.id"
                :data-product-module-id="module.id"
                :aria-label="module.name"
                :aria-pressed="selectedCatalogId === module.id"
                :title="isReadOnly ? `${module.name}（只读模式不可放置）` : `${module.name}：点击后移动到画布放置，或拖拽到画布`"
                :draggable="!isReadOnly"
                :disabled="isReadOnly"
                :class="['w-full p-1.5 text-left', isReadOnly ? 'cursor-not-allowed opacity-70' : 'cursor-grab hover:bg-[#f5f9f1] active:cursor-grabbing']"
                @click="addModule(module)"
                @dragstart="startModuleDrag(module, $event)"
                @dragend="endModuleDrag(module, $event)"
              >
                <span class="block h-9 pointer-events-none"><OfficeCanvasFurniturePreview :template-id="module.id" thumbnail /></span>
                <span class="block truncate text-[10px] font-medium" :title="module.name">{{ module.name }}</span>
                <span class="block mt-0.5 text-[8px] text-muted">{{ module.widthMm }}×{{ module.depthMm }}<span v-if="module.reference"> · {{ module.reference.code }}</span></span>
              </button>
            </div>
          </div>
        </details>
      </section>
    </div>

    <div class="flex-none border-t border-line bg-white px-3 py-2.5">
      <p v-if="message" role="status" class="mb-1.5 text-[10px] leading-relaxed text-[#66745e]">{{ message }}</p>
      <button v-if="store.furniturePlacement" class="mb-1.5 w-full rounded-none border border-line bg-white px-3 py-2 text-[11px] font-semibold text-[#4d713d]" @click="store.cancelFurniturePlacement()">结束摆放</button>
      <p v-if="confirmProblem" data-testid="confirm-problem" class="mb-1.5 text-[10px] leading-relaxed text-amber-600">暂不能确认：{{ confirmProblem }}</p>
      <div v-if="items.length && !isReadOnly" class="grid grid-cols-2 gap-1.5" data-testid="layout-actions">
        <button v-if="!confirmed" class="w-full rounded-none bg-accent px-3 py-2 text-[11px] font-semibold text-white" @click="confirmLayout">确认当前排版</button>
        <button v-else class="w-full rounded-none bg-accent px-3 py-2 text-[11px] font-semibold text-white" @click="store.unconfirmLayout(zone!.id)">重新调整排版</button>
        <button class="w-full rounded-none border border-line px-3 py-1.5 text-[10px] text-muted hover:text-[#a65e4c]" @click="clearLayout">清空排版</button>
      </div>
    </div>
  </section>
</template>
