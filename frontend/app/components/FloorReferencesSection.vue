<script setup lang="ts">
import type { ProjectReferenceImage } from '~/types/workspace'
import { authEnabled } from '~/composables/useAuth'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { FLOOR_REFERENCE_ACCEPT, FLOOR_REFERENCE_MAX, floorReferenceFromUpload } from '~/utils/floorReferences'
import { projectPermissionsFor } from '~/utils/projectPermissions'

const workspace = useWorkspaceStore()
const auth = useAuth()
const officeApi = useOfficeApi()
const referenceSaver = useFloorReferenceSaver()
const { isCollapsed, togglePanel } = useSidebarPanels()
const referencesCollapsed = computed(() => isCollapsed('references'))

const canEdit = computed(() => !workspace.currentProject?.auditView && (!authEnabled || auth.user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT')))
const canChange = computed(() => canEdit.value && !auth.sessionChangePending.value)
const projectId = computed(() => workspace.currentProjectId)
const floorId = computed(() => workspace.currentFloorId)
const images = computed(() => workspace.currentFloor?.referenceImages ?? [])
const saving = computed(() => referenceSaver.isSaving(projectId.value, floorId.value))

const selectedUrl = ref<string | null>(null)
const selectedImage = computed(() => images.value.find(image => image.url === selectedUrl.value) || images.value[0] || null)
const deleteMode = ref(false)
const uploading = ref(false)
const uploadError = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const error = computed(() => uploadError.value || referenceSaver.errorFor(projectId.value, floorId.value))

const PREVIEW_MIN_ZOOM = 1
const PREVIEW_MAX_ZOOM = 3
const previewEl = ref<HTMLElement | null>(null)
const previewImageEl = ref<HTMLImageElement | null>(null)
const previewZoom = ref(PREVIEW_MIN_ZOOM)
const previewPanX = ref(0)
const previewPanY = ref(0)
const isDraggingPreview = ref(false)
let dragStart: { pointerId: number, clientX: number, clientY: number, panX: number, panY: number } | null = null

function resetPreviewZoom() {
  previewZoom.value = PREVIEW_MIN_ZOOM
  previewPanX.value = 0
  previewPanY.value = 0
  isDraggingPreview.value = false
  dragStart = null
}

function clampPreviewPan(zoom: number, x: number, y: number) {
  const element = previewEl.value
  const boxWidth = element?.clientWidth || 0
  const boxHeight = element?.clientHeight || 0
  if (!element || !boxWidth || !boxHeight) return { x: 0, y: 0 }
  const naturalWidth = previewImageEl.value?.naturalWidth || boxWidth
  const naturalHeight = previewImageEl.value?.naturalHeight || boxHeight
  const fit = Math.min(boxWidth / naturalWidth, boxHeight / naturalHeight)
  const maxX = Math.max(0, (naturalWidth * fit * zoom - boxWidth) / 2)
  const maxY = Math.max(0, (naturalHeight * fit * zoom - boxHeight) / 2)
  return { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) }
}

function setPreviewPan(zoom: number, x: number, y: number) {
  const clamped = clampPreviewPan(zoom, x, y)
  previewPanX.value = clamped.x
  previewPanY.value = clamped.y
}

function onPreviewWheel(event: WheelEvent) {
  if (!selectedImage.value || !previewEl.value) return
  event.preventDefault()
  if (!event.deltaY) return
  const rect = previewEl.value.getBoundingClientRect()
  const originX = event.clientX - (rect.left + rect.width / 2)
  const originY = event.clientY - (rect.top + rect.height / 2)
  const current = previewZoom.value
  const next = Math.min(PREVIEW_MAX_ZOOM, Math.max(PREVIEW_MIN_ZOOM, current * Math.exp(-event.deltaY * 0.0015)))
  if (next === current) return
  if (next === PREVIEW_MIN_ZOOM) {
    resetPreviewZoom()
    return
  }
  const ratio = next / current
  const nextX = originX - ratio * (originX - previewPanX.value)
  const nextY = originY - ratio * (originY - previewPanY.value)
  previewZoom.value = next
  setPreviewPan(next, nextX, nextY)
}

function onPreviewPointerDown(event: PointerEvent) {
  if (!selectedImage.value || previewZoom.value <= PREVIEW_MIN_ZOOM || event.button !== 0) return
  dragStart = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, panX: previewPanX.value, panY: previewPanY.value }
  isDraggingPreview.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  event.preventDefault()
}

function onPreviewPointerMove(event: PointerEvent) {
  if (!dragStart || event.pointerId !== dragStart.pointerId) return
  setPreviewPan(previewZoom.value, dragStart.panX + event.clientX - dragStart.clientX, dragStart.panY + event.clientY - dragStart.clientY)
}

function endPreviewDrag(event: PointerEvent) {
  if (!dragStart || event.pointerId !== dragStart.pointerId) return
  dragStart = null
  isDraggingPreview.value = false
}

function onPreviewImageLoad() {
  setPreviewPan(previewZoom.value, previewPanX.value, previewPanY.value)
}

watch([projectId, floorId], () => {
  selectedUrl.value = null
  deleteMode.value = false
  uploadError.value = ''
  resetPreviewZoom()
})
watch(() => selectedImage.value?.url ?? null, resetPreviewZoom)
watch(() => images.value.map(image => image.url).join('|'), () => {
  if (selectedUrl.value && !images.value.some(image => image.url === selectedUrl.value)) selectedUrl.value = null
  if (!images.value.length) deleteMode.value = false
})

function selectImage(image: ProjectReferenceImage) {
  selectedUrl.value = image.url
}

function toggleDeleteMode() {
  if (!canChange.value || uploading.value || saving.value || !images.value.length) return
  deleteMode.value = !deleteMode.value
}

async function pickFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length || !canChange.value || uploading.value || saving.value) return
  const targetProjectId = projectId.value
  const targetFloorId = floorId.value
  uploadError.value = ''
  if (images.value.length + files.length > FLOOR_REFERENCE_MAX) {
    uploadError.value = `参考图片不能超过 ${FLOOR_REFERENCE_MAX} 张`
    return
  }
  uploading.value = true
  try {
    const urls = await officeApi.uploadImages(files)
    const added = urls.map((url, index) => floorReferenceFromUpload(url, files[index]))
    await referenceSaver.addFloorReferences(targetProjectId, targetFloorId, added)
  } catch (cause) {
    if (projectId.value === targetProjectId && floorId.value === targetFloorId) {
      uploadError.value = cause instanceof Error ? cause.message : '图片上传失败'
    }
  } finally {
    uploading.value = false
  }
}

async function removeImage(index: number) {
  if (!canChange.value || uploading.value || saving.value) return
  const target = images.value[index]
  if (!target) return
  uploadError.value = ''
  await referenceSaver.removeFloorReference(projectId.value, floorId.value, target.url)
}
</script>

<template>
  <section class="ref-section flex min-h-0 min-w-0 flex-col" data-testid="floor-references-section" aria-label="参考图">
    <div class="bar flex flex-none items-center justify-between">
      <h2 class="bar-title">参考图</h2>
      <span class="bar-icons">
        <template v-if="canChange">
          <button type="button" class="bar-icon-btn" aria-label="上传参考图" title="上传参考图"
            :disabled="uploading || saving" data-testid="sidebar-upload-reference" @click="fileInput?.click()">
            <svg viewBox="0 0 20 20"><path d="M15.4 6.9A6.3 6.3 0 1 1 4.6 6.9" /><line x1="10" y1="14.2" x2="10" y2="4.2" /><path d="M6.9 7.1L10 4l3.1 3.1" /></svg>
          </button>
          <button type="button" class="bar-icon-btn" :class="{ active: deleteMode }" :aria-pressed="deleteMode"
            aria-label="删除参考图" :title="deleteMode ? '退出删除状态' : '删除参考图'"
            :disabled="uploading || saving || !images.length" data-testid="sidebar-toggle-reference-delete" @click="toggleDeleteMode">
            <svg viewBox="0 0 20 20"><path d="M13.8 3.2l3 3L7.5 15.5l-4 1 1-4L13.8 3.2z" /><line x1="12" y1="5" x2="15" y2="8" /></svg>
          </button>
        </template>
        <SidebarPanelToggle :collapsed="referencesCollapsed" label="参考图" :has-actions="canChange" @toggle="togglePanel('references')" />
      </span>
      <input v-if="canChange" ref="fileInput" type="file" :accept="FLOOR_REFERENCE_ACCEPT" multiple class="hidden"
        aria-label="上传楼层参考图" data-testid="sidebar-reference-file-input" @change="pickFiles">
    </div>
    <div class="ref-body flex min-h-0 flex-1 flex-col">
      <div ref="previewEl" class="ref-preview" :class="{ 'is-zoomed': previewZoom > PREVIEW_MIN_ZOOM, 'is-dragging': isDraggingPreview }"
        data-testid="floor-reference-preview" @wheel="onPreviewWheel" @pointerdown="onPreviewPointerDown"
        @pointermove="onPreviewPointerMove" @pointerup="endPreviewDrag" @pointercancel="endPreviewDrag" @lostpointercapture="endPreviewDrag">
        <img v-if="selectedImage" ref="previewImageEl" :src="sameOriginAssetUrl(selectedImage.url)" :alt="selectedImage.name || '参考图'"
          data-testid="floor-reference-preview-image" class="h-full w-full object-contain" draggable="false"
          :style="{ transform: `translate(${previewPanX}px, ${previewPanY}px) scale(${previewZoom})` }" @load="onPreviewImageLoad">
        <p v-else class="ref-preview-empty">本区域不可动<br>点击下列小图，展示在此区域</p>
      </div>
      <div class="ref-thumbs" data-testid="floor-reference-thumbs">
        <div v-if="images.length" class="thumb-grid">
          <div v-for="(image, index) in images" :key="image.url" class="thumb" :class="{ selected: selectedImage?.url === image.url }">
            <button type="button" class="thumb-btn" :aria-label="`查看参考图 ${image.name || index + 1}`"
              :aria-pressed="selectedImage?.url === image.url" :data-testid="`floor-reference-thumb-${index}`" @click="selectImage(image)">
              <img :src="sameOriginAssetUrl(image.url)" :alt="image.name || `参考图 ${index + 1}`" class="h-full w-full object-contain">
            </button>
            <button v-if="canChange && deleteMode" type="button" class="thumb-delete" :aria-label="`删除参考图 ${index + 1}`"
              data-testid="sidebar-remove-reference" :disabled="uploading || saving" @click="removeImage(index)">
              <AppIcon name="close" size="3" />
            </button>
          </div>
        </div>
        <p v-else class="ref-empty">当前楼层暂无参考图</p>
      </div>
      <p v-if="uploading || saving" class="ref-status" role="status">{{ uploading ? '上传中…' : '正在保存…' }}</p>
      <p v-if="error" class="ref-error" role="alert">{{ error }}</p>
    </div>
  </section>
</template>

<style scoped>
.ref-section { background: #f9f6f6; }
.ref-section.is-collapsed > :not(.bar) { display: none; }
.ref-section.is-collapsed .bar-icon-btn { display: none; }
.bar { height: 36px; padding: 0 12px 0 15px; background: #7733a2; }
.bar-title { color: #fff; font-size: 19px; font-weight: 700; letter-spacing: .6px; line-height: 1; }
.bar-icons { display: flex; align-items: center; gap: 9px; }
.bar-icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 2px; border: 0; border-radius: 4px !important; background: transparent; color: #fff; cursor: pointer; }
.bar-icon-btn:disabled { opacity: .45; cursor: not-allowed; }
.bar-icon-btn.active { background: rgba(255, 255, 255, .18); }
.bar-icon-btn svg { width: 17px; height: 17px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.ref-body { padding: 8px 10px 6px; gap: 6px; }
.ref-preview { position: relative; display: flex; align-items: center; justify-content: center; flex: 1.4 1 0; min-height: 0; overflow: hidden; border: 1px solid #b9b2d6; border-radius: 4px !important; background: #eef1fb; touch-action: none; user-select: none; }
.ref-preview.is-zoomed { cursor: grab; }
.ref-preview.is-dragging { cursor: grabbing; }
.ref-preview img { transform-origin: center center; }
.ref-preview-empty { color: #26262b; font-size: 12.5px; line-height: 1.7; text-align: center; }
.ref-thumbs { flex: 1 1 0; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #d8d5d5 transparent; }
.thumb-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; align-content: start; }
.thumb { position: relative; aspect-ratio: 1; overflow: hidden; border: 1px solid #b9b2d6; border-radius: 4px !important; background: #eef1fb; }
.thumb.selected { border-color: #7733a2; box-shadow: inset 0 0 0 1px #7733a2; }
.thumb-btn { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: transparent; cursor: pointer; }
.thumb-delete { position: absolute; top: 2px; right: 2px; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 9999px !important; background: rgba(255, 255, 255, .92); color: #b42318; cursor: pointer; }
.thumb-delete:disabled { opacity: .45; cursor: not-allowed; }
.ref-empty { padding: 8px 2px; font-size: 12px; color: #8d8a8a; }
.ref-status { flex: none; font-size: 11px; color: #6f6c6c; }
.ref-error { flex: none; font-size: 11px; line-height: 1.4; color: #b42318; overflow-wrap: anywhere; }
</style>
