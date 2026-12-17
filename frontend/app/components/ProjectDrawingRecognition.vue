<script setup lang="ts">
import type { FloorPlanAnalysisResponse, FloorPlanDrawingBounds } from '~/types/floorPlan'
import { drawingFileKind } from '~/utils/drawingUpload'
import { drawingMatchesPlan } from '~/utils/drawingContext'
import { canKeepTraceGeometry, MAX_TRACE_DATA_URL_LENGTH, validTraceBounds } from '~/utils/drawingTrace'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'

const store = useOfficeStore()
const workspace = useWorkspaceStore()
const api = useOfficeApi()
const auth = useAuth()
// 系统管理员巡查视图没有项目 EDIT；图纸页只保留浏览、识别结果与进入画布。
const auditView = computed(() => workspace.currentProject?.auditView === true)
const canEdit = computed(() => !auditView.value && (!authEnabled || auth.user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT')))
const isDocumentManualFloor = computed(() => workspace.currentFloor?.spaceMode === 'DOCUMENT_MANUAL')
const upload = useFloorDrawingUpload({ canEdit, auditView, uploadBlocked: isDocumentManualFloor })
const currentFile = computed(() => upload.currentFile)

const activeTab = ref<'upload' | 'manual'>('upload')
watch(isDocumentManualFloor, manual => {
  if (manual) activeTab.value = 'manual'
}, { immediate: true })
const manualMode = ref<'blank' | 'trace'>('blank')
const traceKeepExisting = ref(true)
const previewZoom = ref(100)
const previewPan = reactive({ x: 0, y: 0 })
const isDraggingPreview = ref(false)
let previewDragOrigin = { x: 0, y: 0, panX: 0, panY: 0 }

const isPreparingTrace = ref(false)
const traceError = ref<string | null>(null)
const manualFileInput = ref<HTMLInputElement | null>(null)
const uploadBusy = computed(() => upload.busy || isPreparingTrace.value)
let disposed = false

function openManualFilePicker() {
  if (!canEdit.value || uploadBusy.value) return
  manualFileInput.value?.click()
}

async function onManualFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  try {
    await upload.acceptDrawing(input.files)
  } finally {
    input.value = ''
  }
}

function traceFileIcon(name: string) {
  const kind = drawingFileKind(name)
  if (kind === 'PDF') return 'file'
  if (kind === 'IMAGE') return 'photo'
  if (kind === 'CAD') return 'cube'
  return 'folder'
}

onBeforeUnmount(() => {
  disposed = true
})

watch(() => upload.currentFile?.drawingId || upload.currentFile?.name, () => resetPreviewView())

function recognizedPreviewImage() {
  return upload.recognizedPreviewImage()
}

const traceDraftPreview = computed(() => upload.activeTrace && store.floorPlan?.previewUrl
  ? sameOriginAssetUrl(store.floorPlan.previewUrl) : null)
const displayPreviewUrl = computed(() => (activeTab.value === 'manual' ? traceDraftPreview.value : null)
  || recognizedPreviewImage() || upload.localPreviewUrl)
const displayPreviewAlt = computed(() => (recognizedPreviewImage() ? '图纸预览' : '本地图纸预览'))

const uploadSummaryHint = computed(() => {
  if (upload.trackingPaused) return '后台识别继续进行，可随时继续查询'
  if (upload.isParsing || upload.hasRunningResult) return '正在识别图纸空间，完成后即可进入空间设计'
  if (upload.activeTrace) return '描摹稿已就绪，可继续编辑现有空间'
  if (upload.recognitionResult && upload.recognitionResult.status !== 'failed') {
    const count = upload.totalRecognizedRooms
    return count > 0
      ? `已识别 ${count} 个空间区域 · 点击右侧进入空间设计微调与校准`
      : '识别已完成 · 点击右侧进入空间设计核对与补充'
  }
  if (upload.canOpenCurrentDrawing) return '图纸已就绪，点击右侧进入空间设计'
  return '上传并识别图纸后即可进入空间设计'
})

async function applyAndEnterSpaceDesign() {
  if (!canEdit.value) return
  const id = upload.analysisId
  const floorId = api.projectId
  if (!id || !floorId) return
  if (!await upload.applyRecognitionToCanvas() || api.projectId !== floorId) return
  await navigateTo({ path: '/canvas', query: { analysisId: id, mode: 'overview', floorId } })
}

const hasCanvasContent = computed(() => !!store.files.length || !!store.floorPlan || !!store.zones.length)

async function enterCurrentDrawing() {
  if (!upload.canOpenCurrentDrawing) return
  if (store.floorPlan?.inputMode === 'manual' && drawingMatchesPlan(store.files[0], store.floorPlan)) {
    await navigateTo({ path: '/canvas', query: { mode: 'overview', floorId: api.projectId } })
    return
  }
  const id = store.files[0]?.analysisId
  if (canEdit.value && id && id === upload.analysisId && upload.canApplyRecognition) {
    await applyAndEnterSpaceDesign()
  } else {
    await navigateTo(id
      ? { path: '/canvas', query: { analysisId: id, mode: 'overview', floorId: api.projectId } }
      : { path: '/canvas', query: { floorId: api.projectId } })
  }
}

async function startHandDrawing() {
  if (!canEdit.value || uploadBusy.value || auth.sessionChangePending.value) return
  const floorId = api.projectId
  const scope = auth.storageScope.value
  const generation = auth.sessionGeneration.value
  const revision = store.canvasRevision
  if (!floorId || store.workspaceId !== floorId) return
  if (hasCanvasContent.value && !window.confirm('手动画图将从空白画布开始：当前图纸与已绘空间会被清空（空间可在画布中撤销，图纸需重新上传）。是否继续？')) return
  const current = upload.currentFile
  await upload.clearForBlankCanvas(floorId, scope)
  if (disposed || !canEdit.value || api.projectId !== floorId || store.workspaceId !== floorId
    || auth.storageScope.value !== scope || auth.sessionGeneration.value !== generation || auth.sessionChangePending.value
    || (store.files[0] ?? null) !== current || store.canvasRevision !== revision) return
  store.startHandDrawing()
  await navigateTo({ path: '/canvas', query: { mode: 'overview', entry: 'blank', floorId } })
}

const traceImageUrl = computed(() => traceDraftPreview.value || recognizedPreviewImage() || upload.localPreviewUrl)
const traceSourcePlan = computed<FloorPlanAnalysisResponse | null>(() => {
  const file = currentFile.value
  const url = traceImageUrl.value
  if (!file || !url || url === upload.localPreviewUrl) return null
  const saved = store.floorPlan
  if (saved && drawingMatchesPlan(file, saved)
    && sameOriginAssetUrl(saved.previewUrl || saved.referenceImageUrl || saved.imageUrl || '') === url) return saved
  const recognized = upload.recognitionResult
  if (file.analysisId && recognized?.analysisId === file.analysisId
    && (!recognized.projectId || recognized.projectId === api.projectId)) return recognized
  return null
})
const traceSourceBounds = computed(() => {
  const bounds = traceSourcePlan.value?.previewBounds || traceSourcePlan.value?.drawingBounds
  return validTraceBounds(bounds) ? bounds : null
})
const traceCanKeepExisting = computed(() => {
  const file = currentFile.value
  const bounds = traceSourceBounds.value
  const url = traceImageUrl.value
  return !!(file && bounds && url && canKeepTraceGeometry(file, store.floorPlan, traceSourcePlan.value, bounds, url))
})
const canStartUnderlayTracing = computed(() => canEdit.value && !uploadBusy.value && !!currentFile.value && !!traceImageUrl.value
  && (!store.zones.length || !traceKeepExisting.value || traceCanKeepExisting.value))
const needsPdfOrCadPreviewHint = computed(() => {
  if (!currentFile.value) return false
  const t = drawingFileKind(currentFile.value.name)
  return (t === 'PDF' || t === 'CAD') && !traceImageUrl.value
})

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('无法读取图纸图像，请重新上传后再试'))
    img.src = src
  })
}

async function prepareTraceAsset(url: string, fromLocalObjectUrl: boolean): Promise<{ previewUrl: string; width: number; height: number }> {
  const img = await loadImageElement(url)
  const rawW = img.naturalWidth
  const rawH = img.naturalHeight
  if (!rawW || !rawH) throw new Error('底图没有可用的图像尺寸')
  if (!fromLocalObjectUrl) return { previewUrl: url, width: rawW, height: rawH }
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器无法准备可保存的底图')
  for (const maxDimension of [2400, 1800, 1200, 900]) {
    const scale = Math.min(1, maxDimension / Math.max(rawW, rawH))
    canvas.width = Math.max(1, Math.round(rawW * scale))
    canvas.height = Math.max(1, Math.round(rawH * scale))
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const png = canvas.toDataURL('image/png')
    const previewUrl = png.length <= MAX_TRACE_DATA_URL_LENGTH ? png : canvas.toDataURL('image/jpeg', 0.86)
    if (previewUrl.length <= MAX_TRACE_DATA_URL_LENGTH) return { previewUrl, width: canvas.width, height: canvas.height }
  }
  throw new Error('底图无法压缩到可保存的大小，请缩小图片后再试')
}

async function startUnderlayTracing() {
  const file = currentFile.value
  const imageUrl = traceImageUrl.value
  const sourcePlan = traceSourcePlan.value
  const sourceBounds = traceSourceBounds.value
  const floorId = api.projectId
  const scope = auth.storageScope.value
  const generation = auth.sessionGeneration.value
  const revision = store.canvasRevision
  if (!canStartUnderlayTracing.value || !file || !imageUrl || !floorId || auth.sessionChangePending.value) return
  const isCurrent = () => !disposed && canEdit.value && api.projectId === floorId && store.workspaceId === floorId
    && auth.storageScope.value === scope && auth.sessionGeneration.value === generation && !auth.sessionChangePending.value
  const keepExistingZones = store.zones.length > 0 && traceKeepExisting.value
  if (!keepExistingZones && (store.objects.length || store.cart.length)
    && !window.confirm('重新描摹将清空当前楼层的空间、家具和选品。是否继续？')) return
  isPreparingTrace.value = true
  traceError.value = null
  try {
    const asset = await prepareTraceAsset(imageUrl, imageUrl === upload.localPreviewUrl)
    if (!isCurrent() || currentFile.value !== file || store.canvasRevision !== revision) return
    const previewBounds: FloorPlanDrawingBounds = sourceBounds ?? { minX: 0, minY: 0, maxX: asset.width, maxY: asset.height }
    const started = await store.startUnderlayTracing({
      floorId,
      drawing: file,
      previewUrl: asset.previewUrl,
      previewBounds,
      sourcePlan: sourceBounds ? sourcePlan : null,
      keepExistingZones,
    })
    if (started && isCurrent()) await navigateTo({ path: '/canvas', query: { mode: 'overview', entry: 'trace', floorId } })
  } catch (error) {
    if (isCurrent()) traceError.value = error instanceof Error ? error.message : '准备描摹底图失败'
  } finally {
    isPreparingTrace.value = false
  }
}

function adjustZoom(delta: number) {
  previewZoom.value = Math.min(400, Math.max(40, previewZoom.value + delta))
}

function resetPreviewView() {
  previewZoom.value = 100
  previewPan.x = 0
  previewPan.y = 0
}

function onPreviewWheel(e: WheelEvent) {
  adjustZoom(e.deltaY < 0 ? 12 : -12)
}

function onPreviewPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  const el = e.currentTarget as HTMLElement | null
  el?.setPointerCapture?.(e.pointerId)
  isDraggingPreview.value = true
  previewDragOrigin = { x: e.clientX, y: e.clientY, panX: previewPan.x, panY: previewPan.y }
}

function onPreviewPointerMove(e: PointerEvent) {
  if (!isDraggingPreview.value) return
  previewPan.x = previewDragOrigin.panX + (e.clientX - previewDragOrigin.x)
  previewPan.y = previewDragOrigin.panY + (e.clientY - previewDragOrigin.y)
}

function onPreviewPointerUp(e: PointerEvent) {
  if (!isDraggingPreview.value) return
  const el = e.currentTarget as HTMLElement | null
  if (el?.hasPointerCapture?.(e.pointerId)) {
    el.releasePointerCapture(e.pointerId)
  }
  isDraggingPreview.value = false
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-3">
    <!-- 1. 楼层标识 + 平级模式切换（两行紧凑排布） -->
    <div class="flex flex-none flex-col gap-2">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 data-testid="drawing-workbench-floor" class="inline-flex items-center gap-1.5 rounded-full bg-accent-tint px-3 py-1 text-xs font-semibold text-accent-ink">
          {{ workspace.currentFloorName }} · 图纸与绘图
        </h2>
        <span v-if="!canEdit" class="text-xs font-semibold text-accent-ink">只读查看</span>
      </div>

      <div v-if="canEdit" role="tablist" aria-label="图纸与绘图模式" class="inline-flex w-fit overflow-hidden rounded-xl border border-line bg-white p-1">
        <button
          type="button"
          role="tab"
          data-testid="mode-tab-upload"
          :aria-selected="activeTab === 'upload'"
          :disabled="isDocumentManualFloor"
          :title="isDocumentManualFloor ? '当前楼层已选择文档手画空间，不能上传图纸' : undefined"
          class="flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition"
          :class="activeTab === 'upload'
            ? 'bg-accent text-white shadow-xs'
            : 'text-muted hover:bg-[#f8f7fa] hover:text-ink'"
          @click="!isDocumentManualFloor && (activeTab = 'upload')"
        >
          <AppIcon name="upload" size="4" />
          <span>上传图纸</span>
        </button>
        <button
          type="button"
          role="tab"
          data-testid="mode-tab-manual"
          :aria-selected="activeTab === 'manual'"
          class="flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition"
          :class="activeTab === 'manual'
            ? 'bg-accent text-white shadow-xs'
            : 'text-muted hover:bg-[#f8f7fa] hover:text-ink'"
          @click="activeTab = 'manual'"
        >
          <AppIcon name="pencil" size="4" />
          <span>手动画图</span>
        </button>
      </div>
      <p v-if="isDocumentManualFloor" class="text-xs text-muted">当前楼层已选择文档手画空间，不能上传图纸；如需识别，请清空楼层数据后重选。</p>
    </div>

    <!-- 2. 主体两栏：左窄通高一体卡片 + 右宽展示区 -->
    <div class="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[290px_1fr]">
      <!-- 左栏 -->
      <aside class="flex h-full min-h-0 flex-col gap-4 overflow-auto rounded-2xl border border-line bg-white p-4">
        <!-- Tab 1: 上传图纸左栏 -->
        <FloorDrawingUploadPanel v-if="!canEdit || activeTab === 'upload'" :upload="upload" :can-edit="canEdit">
          <template v-if="canEdit" #trigger="{ openFilePicker, busy: panelBusy }">
            <div
              role="button"
              :tabindex="panelBusy ? -1 : 0"
              :aria-disabled="panelBusy"
              class="flex min-h-[156px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-accent-line bg-[#faf9fc] px-3 py-4 text-center transition hover:border-accent hover:bg-accent-tint/50"
              @click="openFilePicker"
              @keydown.enter.prevent="openFilePicker"
              @keydown.space.prevent="openFilePicker"
            >
              <div class="grid h-10 w-10 place-items-center rounded-full bg-accent-tint text-accent-ink">
                <AppIcon name="upload" size="5" />
              </div>
              <strong class="text-sm text-ink">{{ currentFile ? '点击或拖拽以更换图纸' : '点击或拖拽上传办公图纸' }}</strong>
              <span class="text-[11px] text-muted">支持单张 PDF、PNG/JPG、DWG/DXF</span>
              <div class="flex flex-wrap justify-center gap-1.5">
                <span class="rounded-md border border-line bg-white px-2 py-0.5 text-[10px] text-muted">PDF</span>
                <span class="rounded-md border border-line bg-white px-2 py-0.5 text-[10px] text-muted">PNG/JPG</span>
                <span class="rounded-md border border-line bg-white px-2 py-0.5 text-[10px] text-muted">DWG/DXF</span>
              </div>
            </div>
          </template>
        </FloorDrawingUploadPanel>

        <!-- Tab 2: 手动画图左栏 -->
        <template v-else>
          <div class="flex flex-col gap-3">
            <input
              v-if="canEdit"
              ref="manualFileInput"
              type="file"
              :disabled="uploadBusy"
              aria-label="上传一张办公图纸"
              accept=".pdf,.png,.jpg,.jpeg,.dwg,.dxf"
              hidden
              @change="onManualFileChange"
            >
            <div class="text-xs font-semibold text-ink">选择手动画图起手方式</div>

            <button
              type="button"
              data-testid="manual-mode-blank"
              class="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition"
              :class="manualMode === 'blank'
                ? 'border-accent bg-accent-tint/60'
                : 'border-line bg-white hover:border-accent-line'"
              @click="manualMode = 'blank'"
            >
              <span class="text-sm font-semibold text-ink">从空白页面开始画</span>
              <span
                class="grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[10px]"
                :class="manualMode === 'blank' ? 'border-accent bg-accent text-white' : 'border-line bg-white'"
              >
                <span v-if="manualMode === 'blank'">✓</span>
              </span>
            </button>

            <button
              type="button"
              data-testid="manual-mode-trace"
              class="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition"
              :class="manualMode === 'trace'
                ? 'border-accent bg-accent-tint/60'
                : 'border-line bg-white hover:border-accent-line'"
              @click="manualMode = 'trace'"
            >
              <span class="text-sm font-semibold text-ink">垫图描摹</span>
              <span
                class="grid h-4 w-4 shrink-0 place-items-center rounded-full border text-[10px]"
                :class="manualMode === 'trace' ? 'border-accent bg-accent text-white' : 'border-line bg-white'"
              >
                <span v-if="manualMode === 'trace'">✓</span>
              </span>
            </button>

            <div v-if="manualMode === 'trace'" class="mt-1 flex flex-col gap-3 border-t border-line pt-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-ink">描摹底图</span>
                <button
                  type="button"
                  class="text-xs font-semibold text-accent-ink hover:underline"
                  :disabled="uploadBusy"
                  @click="openManualFilePicker"
                >
                  {{ currentFile ? '更换图纸' : '上传图纸' }}
                </button>
              </div>

              <div v-if="currentFile" class="flex items-center gap-2.5 rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5">
                <div class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-tint text-accent-ink">
                  <AppIcon :name="traceFileIcon(currentFile.name)" size="4" />
                </div>
                <div class="min-w-0 flex-1">
                  <div class="truncate text-xs font-semibold text-ink">{{ currentFile.name }}</div>
                  <div class="text-[11px] text-muted">已关联当前楼层图纸 · 跳过识别直接描摹</div>
                </div>
              </div>

              <div
                v-else
                role="button"
                :tabindex="uploadBusy ? -1 : 0"
                :aria-disabled="uploadBusy"
                class="flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-accent-line bg-[#faf9fc] px-3 py-4 text-center transition hover:border-accent hover:bg-accent-tint/50"
                @click="openManualFilePicker"
                @keydown.enter.prevent="openManualFilePicker"
                @keydown.space.prevent="openManualFilePicker"
                @drop.prevent="upload.onDrop"
                @dragover.prevent
              >
                <AppIcon name="upload" size="5" class="text-accent-ink" />
                <span class="text-xs font-semibold text-ink">点击或拖拽上传底图（推荐 PNG/JPG）</span>
              </div>

              <div v-if="traceError || upload.uploadError" role="alert" class="rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-2.5 text-xs text-[#9e3a3a]">
                {{ traceError || upload.uploadError }}
              </div>

              <div v-if="needsPdfOrCadPreviewHint" class="rounded-xl border border-[#f1d7ad] bg-[#fffaf1] p-2.5 text-[11px] leading-relaxed text-[#8b6b42]">
                PNG/JPG 可直接免识别垫图描摹；当前 PDF/CAD 需先在「上传图纸」中触发一次解析以生成标准底图。
              </div>

              <div v-if="store.zones.length > 0" class="rounded-xl border border-line bg-[#faf9fc] p-3 space-y-2">
                <div class="text-xs font-semibold text-ink">当前楼层已有 {{ store.zones.length }} 个空间</div>
                <label class="flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input v-model="traceKeepExisting" type="radio" :value="true" :disabled="!traceCanKeepExisting" class="accent-[var(--accent)]">
                  <span>保留现有空间，对照底图继续补画</span>
                </label>
                <label class="flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input v-model="traceKeepExisting" type="radio" :value="false" class="accent-[var(--accent)]">
                  <span>清空现有空间，纯底图重新描摹</span>
                </label>
                <p v-if="!traceCanKeepExisting" class="text-[11px] text-muted">底图与现有空间的来源或坐标范围不一致。请使用原底图，或选择清空后重新描摹。</p>
              </div>
            </div>
          </div>

          <div class="mt-auto border-t border-line pt-3 text-[11px] text-muted">
            当前楼层：{{ workspace.currentFloorName }} · 统一毫米坐标
          </div>
        </template>
      </aside>

      <!-- 右栏：图纸预览区 + 底部跳转 -->
      <section class="flex min-h-0 flex-col gap-3">
        <div class="relative flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-white">
          <!-- 预览缩放控件 -->
          <div
            v-if="!(activeTab === 'manual' && manualMode === 'blank') && displayPreviewUrl"
            class="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-lg border border-line bg-white/95 p-1 shadow-sm"
          >
            <button type="button" class="h-7 w-7 rounded text-xs font-semibold hover:bg-[#f4f2f7]" title="放大" @click="adjustZoom(15)">+</button>
            <button type="button" class="h-7 w-7 rounded text-xs font-semibold hover:bg-[#f4f2f7]" title="缩小" @click="adjustZoom(-15)">-</button>
            <button type="button" class="rounded px-2 py-1 text-[11px] font-medium text-muted hover:bg-[#f4f2f7] hover:text-ink" @click="resetPreviewView">
              适应视图 ({{ previewZoom }}%)
            </button>
          </div>

          <!-- 空白画布预览 -->
          <div
            v-if="activeTab === 'manual' && manualMode === 'blank'"
            class="flex flex-1 flex-col items-center justify-center gap-4 bg-[#faf9fc] p-6 text-center"
            style="background-image: linear-gradient(to right, rgba(124, 58, 237, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(124, 58, 237, 0.06) 1px, transparent 1px); background-size: 28px 28px;"
          >
            <div class="flex h-44 w-full max-w-[440px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-accent bg-accent-tint/40 px-6">
              <span class="text-base font-bold text-accent-ink">{{ workspace.currentFloorName }} · 空白毫米画布</span>
              <span class="text-xs text-muted">自由绘制房间轮廓，画完直接用于家具排版、选品与效果图</span>
            </div>
            <div class="flex flex-wrap justify-center gap-2 text-[11px] text-muted">
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">矩形快画</span>
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">多边形描边</span>
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">数值改尺寸</span>
              <span class="rounded-lg border border-line bg-white px-2.5 py-1">空间模板</span>
            </div>
          </div>

          <!-- 图纸图片预览（支持鼠标滚轮缩放 & 左键拖动平移） -->
          <div
            v-else-if="displayPreviewUrl"
            class="flex min-h-0 flex-1 select-none items-center justify-center overflow-hidden bg-[#faf9fc] p-4"
            :class="isDraggingPreview ? 'cursor-grabbing' : 'cursor-grab'"
            @wheel.prevent="onPreviewWheel"
            @pointerdown="onPreviewPointerDown"
            @pointermove="onPreviewPointerMove"
            @pointerup="onPreviewPointerUp"
            @pointercancel="onPreviewPointerUp"
          >
            <img
              :src="displayPreviewUrl"
              :alt="displayPreviewAlt"
              draggable="false"
              class="pointer-events-none max-h-full max-w-full rounded-lg object-contain"
              :class="isDraggingPreview ? '' : 'transition-transform duration-75'"
              :style="{ transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom / 100})`, transformOrigin: 'center center' }"
            >
          </div>

          <!-- 无图预览占位 -->
          <div v-else class="flex flex-1 flex-col items-center justify-center gap-2 bg-[#faf9fc] p-8 text-center text-xs text-muted">
            <AppIcon name="photo" size="8" class="text-muted/70" />
            <template v-if="currentFile">
              <strong class="text-sm text-ink">{{ currentFile.name }} 已就绪</strong>
              <span>
                {{ activeTab === 'upload'
                  ? '点击左侧「识别图纸」开始解析，或切换「手动画图 → 垫图描摹」'
                  : '请先在「上传图纸」中触发一次解析以生成底图，或直接上传 PNG/JPG 图片' }}
              </span>
            </template>
            <template v-else>
              <strong class="text-sm text-ink">图纸预览区</strong>
              <span>上传 PDF、PNG/JPG 或 CAD 图纸后，将在这里实时展示图纸与识别结果</span>
            </template>
          </div>
        </div>

        <!-- 底部统一入口栏 -->
        <div class="flex flex-none flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3">
          <template v-if="!canEdit || activeTab === 'upload'">
            <span class="text-xs text-muted">{{ canEdit ? uploadSummaryHint : '可查看已保存的图纸和空间' }}</span>
            <button
              v-if="canEdit && upload.activeTrace && upload.recognitionResult?.rooms?.length && !upload.hasRunningResult && upload.recognitionResult.status !== 'failed'"
              type="button" class="px-3 py-2 text-xs font-semibold text-accent-ink underline" :disabled="uploadBusy"
              @click="applyAndEnterSpaceDesign"
            >应用识别结果</button>
            <button
              type="button"
              data-testid="enter-space-design"
              :disabled="!upload.canOpenCurrentDrawing"
              :title="upload.canOpenCurrentDrawing ? undefined : '请先上传并识别当前图纸'"
              class="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              @click="enterCurrentDrawing"
            >
              <span>进入空间设计</span>
              <AppIcon name="arrowRight" size="4" />
            </button>
          </template>

          <template v-else-if="manualMode === 'blank'">
            <span class="text-xs text-muted">将进入空白毫米画布，并自动激活「画新空间」工具</span>
            <button
              type="button"
              data-testid="start-hand-drawing"
              :disabled="uploadBusy"
              class="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              @click="startHandDrawing"
            >
              <span>进入空间设计</span>
              <AppIcon name="arrowRight" size="4" />
            </button>
          </template>

          <template v-else>
            <span class="text-xs text-muted">
              {{ canStartUnderlayTracing ? '底图已就绪，进入空间设计后校准比例即可沿图描摹' : '请先在左侧准备可描摹的图纸底图' }}
            </span>
            <button
              type="button"
              data-testid="start-underlay-tracing"
              :disabled="!canStartUnderlayTracing"
              class="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
              @click="startUnderlayTracing"
            >
              <span>{{ isPreparingTrace ? '正在准备底图…' : '进入空间设计（垫图描摹）' }}</span>
              <AppIcon name="arrowRight" size="4" />
            </button>
          </template>
        </div>
      </section>
    </div>

  </div>
</template>
