<script setup lang="ts">
import type { FloorDrawingUpload } from '~/composables/useFloorDrawingUpload'
import { drawingFileKind, type DrawingFileKind } from '~/utils/drawingUpload'
import { mapRoomType } from '~/utils/floorPlan'
import { ZONE_TYPES } from '~/utils/sample'

const props = withDefaults(defineProps<{ upload: FloorDrawingUpload; canEdit: boolean; showRecognizeButton?: boolean; barOnly?: boolean }>(), {
  showRecognizeButton: true,
  barOnly: false,
})
const floorPlanApi = useFloorPlanApi()
const availableModels = ref<string[]>([])
const modelError = ref(false)
let modelRequest: AbortController | undefined
const showModelSelect = computed(() => {
  const drawing = props.upload.currentFile
  if (!props.canEdit || !drawing || drawing.mock) return false
  const kind = drawingFileKind(drawing.name)
  return kind === 'IMAGE' || kind === 'PDF'
})
const modelLabels: Record<string, string> = {
  'qwen3-vl-plus': 'Qwen3-VL-Plus',
  'qwen4-max': 'Qwen4-Max',
  'gemini-4-neon': 'Gemini 4 Neon',
  'gpt-6.2-sol': 'GPT-6.2 Sol',
  'gpt-6.2-astra': 'GPT-6.2 Astra',
}

async function loadModels() {
  modelRequest?.abort()
  const request = new AbortController()
  modelRequest = request
  props.upload.loadingModels = true
  modelError.value = false
  try {
    const result = await floorPlanApi.getModels(request.signal)
    if (request.signal.aborted) return
    if (!Array.isArray(result?.models)) throw new Error('模型列表无效')
    availableModels.value = result.models
    const current = props.upload.selectedModel
    if (!current || !result.models.includes(current)) {
      props.upload.selectedModel = result.defaultModel && result.models.includes(result.defaultModel)
        ? result.defaultModel : result.models[0]
    }
  } catch {
    if (!request.signal.aborted) modelError.value = true
  } finally {
    if (modelRequest === request) props.upload.loadingModels = false
  }
}

watch(showModelSelect, (visible) => {
  if (visible) void loadModels()
  else modelRequest?.abort()
}, { immediate: true })
onBeforeUnmount(() => {
  modelRequest?.abort()
  props.upload.loadingModels = false
})

const recognitionActive = computed(() => props.upload.isParsing || props.upload.hasRunningResult)
const recognitionPercent = ref(2)
const recognitionStageLabel = ref('正在上传并创建识别任务…')

function onProgressChange(value: { percent: number; stageLabel: string }) {
  recognitionPercent.value = value.percent
  recognitionStageLabel.value = value.stageLabel
}
const fileInput = ref<HTMLInputElement | null>(null)

function openFilePicker() {
  if (!props.canEdit || props.upload.busy) return
  fileInput.value?.click()
}

async function onFileChange(e: Event) {
  if (!props.canEdit) return
  const input = e.target as HTMLInputElement
  try {
    await props.upload.acceptDrawing(input.files)
  } finally {
    input.value = ''
  }
}

function fileIcon(type: DrawingFileKind) {
  if (type === 'PDF') return 'file'
  if (type === 'IMAGE') return 'photo'
  if (type === 'CAD') return 'cube'
  return 'folder'
}

function fileLabel(type: DrawingFileKind) {
  if (type === 'PDF') return 'PDF 文档'
  if (type === 'IMAGE') return '图片'
  if (type === 'CAD') return 'CAD 图纸'
  return '文件'
}

function roomTypeText(type?: string) {
  if (!type) return '未命名空间'
  const zoneType = mapRoomType(type)
  return ZONE_TYPES.find(([key]) => key === zoneType)?.[1] ?? '未命名空间'
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function recognizeLabel(name: string, mock: boolean) {
  if (mock) return '演示文件'
  return drawingFileKind(name) === 'CAD' ? '识别 CAD' : '识别图纸'
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-3">
    <div class="flex flex-col gap-3">
      <input
        v-if="canEdit"
        ref="fileInput"
        type="file"
        :disabled="upload.busy"
        aria-label="上传一张办公图纸"
        accept=".pdf,.png,.jpg,.jpeg,.dwg,.dxf"
        hidden
        @change="onFileChange"
      >

      <div @drop.prevent="canEdit && upload.onDrop($event)" @dragover.prevent>
        <slot name="trigger" :open-file-picker="openFilePicker" :busy="upload.busy" :editable="canEdit"
          :recognizing="recognitionActive" :progress-percent="recognitionPercent" :progress-stage="recognitionStageLabel" />
        <RecognitionProgress
          v-if="barOnly && recognitionActive"
          bar-only
          :progress="upload.recognitionResult?.processing"
          :pending="upload.isParsing || upload.hasRunningResult"
          :room-count="upload.totalRecognizedRooms"
          :source="upload.recognitionSource"
          @progress-change="onProgressChange"
        />
      </div>

      <div v-if="showModelSelect && (upload.loadingModels || availableModels.length || modelError || upload.recognitionResult?.model)" class="space-y-1.5 text-xs">
        <label v-if="upload.loadingModels || availableModels.length" class="flex items-center justify-between gap-2 text-muted">
          <span class="shrink-0">识别模型</span>
          <select v-model="upload.selectedModel" aria-label="识别模型"
            :disabled="upload.loadingModels || upload.busy || upload.hasPendingTask || upload.zoneOverwritePending"
            class="min-w-0 flex-1 rounded-lg border border-line bg-white px-2 py-1.5 text-ink disabled:opacity-50">
            <option v-if="!availableModels.length" :value="undefined" disabled>正在读取模型…</option>
            <option v-for="model in availableModels" :key="model" :value="model">{{ modelLabels[model] || model }}</option>
          </select>
        </label>
        <button v-if="modelError" type="button" class="text-accent-ink underline" @click="loadModels">重新读取识别模型</button>
        <p v-if="upload.recognitionResult?.model" class="text-muted">
          本次识别 · {{ modelLabels[upload.recognitionResult.model] || upload.recognitionResult.model }}
        </p>
      </div>

      <template v-if="!barOnly">
      <div v-if="upload.uploadError" role="alert" class="rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-2.5 text-xs text-[#9e3a3a]">
        {{ upload.uploadError }}
      </div>

      <!-- 当前已选文件 -->
      <div
        v-if="upload.currentFile"
        class="flex items-center gap-2.5 rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5"
      >
        <div class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-tint text-accent-ink">
          <AppIcon :name="fileIcon(drawingFileKind(upload.currentFile.name))" size="4" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="truncate text-xs font-semibold text-ink">{{ upload.currentFile.name }}</div>
          <div class="text-[11px] text-muted">{{ fileLabel(drawingFileKind(upload.currentFile.name)) }} · {{ fmtSize(upload.currentFile.size) }}</div>
        </div>
        <label v-if="canEdit && drawingFileKind(upload.currentFile.name) === 'PDF' && !upload.currentFile.mock" class="flex items-center gap-1 text-[11px] text-muted">
          第
          <input
            v-model.number="upload.pdfPages[upload.currentFile.name]"
            placeholder="1"
            type="number"
            min="1"
            step="1"
            :disabled="upload.busy || upload.hasPendingTask"
            :aria-label="`${upload.currentFile.name} 识别页码`"
            class="w-11 rounded border border-line bg-white px-1 py-0.5 text-center text-xs text-ink"
            @click.stop
          >
          页
        </label>
        <button
          v-if="canEdit"
          type="button"
          class="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-white hover:text-[#9e3a3a]"
          :disabled="upload.busy"
          :aria-label="`移除 ${upload.currentFile.name}`"
          @click.stop="upload.removeFile(upload.currentFile.name)"
        >
          <AppIcon name="close" size="3.5" />
        </button>
      </div>

      <!-- 识别 -->
      <div v-if="canEdit && showRecognizeButton" class="flex items-center gap-2">
        <button
          v-if="showRecognizeButton"
          type="button"
          data-testid="recognize-drawing"
          class="flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="upload.recognizeDisabled"
          :title="upload.currentFile?.mock ? '演示文件无法识别，请重新上传真实文件' : ''"
          @click="upload.currentFile && upload.requestRecognition(upload.currentFile)"
        >
          <AppIcon name="fitScreen" size="4" />
          <span v-if="upload.isParsing">{{ upload.activeFile === upload.currentFile?.name ? '识别中…' : '处理中…' }}</span>
          <span v-else>{{ upload.currentFile ? recognizeLabel(upload.currentFile.name, upload.currentFile.mock) : '识别图纸' }}</span>
        </button>
      </div>
      </template>
    </div>

    <div v-if="!barOnly" class="flex flex-col gap-3">
      <h3 v-if="!canEdit" class="text-sm font-semibold text-ink">图纸识别结果</h3>
      <!-- 识别进度条 -->
      <RecognitionProgress
        v-if="upload.isParsing || upload.recognitionResult?.processing"
        :progress="upload.recognitionResult?.processing"
        :pending="upload.isParsing"
        :room-count="upload.totalRecognizedRooms"
        :source="upload.recognitionSource"
      />

      <!-- 识别完成概览 -->
      <div
        v-if="upload.recognitionResult && !upload.hasRunningResult && upload.recognitionResult.status !== 'failed'"
        class="grid grid-cols-2 gap-2"
      >
        <div class="rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5">
          <div class="text-[11px] text-muted">识别空间</div>
          <div class="mt-0.5 text-base font-bold text-ink tabular-nums">{{ upload.totalRecognizedRooms }} 个</div>
        </div>
        <div class="rounded-xl border border-line bg-[#faf9fc] px-3 py-2.5">
          <div class="text-[11px] text-muted">尺寸状态</div>
          <div class="mt-0.5 text-sm font-bold" :class="upload.recognitionResult?.unitResolution?.canonicalUnit === 'px' ? 'text-[#c97d1a]' : 'text-accent-ink'">
            {{ upload.recognitionResult?.unitResolution?.canonicalUnit === 'px' ? '待校准' : '已校准' }}
          </div>
        </div>
      </div>

      <details v-if="!canEdit && !upload.hasRunningResult && upload.recognitionResult?.rooms?.length" class="text-xs text-muted">
        <summary class="font-semibold text-ink">房间明细</summary>
        <ul class="mt-2 space-y-1">
          <li v-for="room in upload.recognitionResult.rooms" :key="room.roomId">{{ room.label || roomTypeText(room.roomType) }}</li>
        </ul>
      </details>

      <!-- 未开始识别时的轻量流程指引 -->
      <div
        v-if="canEdit && !upload.isParsing && !upload.recognitionResult && !upload.parseError"
        class="space-y-2 rounded-xl border border-line bg-[#faf9fc] p-3 text-[11px] text-muted"
      >
        <div class="font-semibold text-ink">识别流程</div>
        <ol class="space-y-1.5">
          <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-line bg-white text-[10px]">1</span>上传平面图纸（PDF / 图片 / CAD）</li>
          <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-line bg-white text-[10px]">2</span>解析生成标准底图</li>
          <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-line bg-white text-[10px]">3</span>提取空间轮廓与房间名称</li>
          <li class="flex items-center gap-2"><span class="grid h-4 w-4 shrink-0 place-items-center rounded-full border border-line bg-white text-[10px]">4</span>进入空间设计校准与微调</li>
        </ol>
      </div>
      <p v-if="!canEdit && !upload.isParsing && !upload.recognitionResult && !upload.parseError" class="text-xs text-muted">当前图纸暂无识别结果</p>

      <div v-if="upload.parseError" role="alert" class="flex flex-col gap-2 rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-3 text-xs text-[#9e3a3a]">
        <div class="flex items-start gap-2">
          <AppIcon name="warning" size="4" class="mt-0.5 shrink-0" />
          <span>{{ upload.parseError }}</span>
        </div>
      </div>
      <button
        v-if="upload.canResumeTracking"
        type="button"
        class="self-start text-xs font-semibold text-accent-ink underline"
        @click="upload.resumeRecognition"
      >
        继续查询识别进度
      </button>
      <slot name="result-actions" />
    </div>

    <template v-if="barOnly">
      <div v-if="canEdit && upload.currentFile && drawingFileKind(upload.currentFile.name) === 'PDF'
        && (!upload.currentFile.analysisId || upload.parseError) && !upload.isParsing && !upload.hasRunningResult"
        class="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 text-xs text-ink"
        data-testid="overview-pdf-page-controls">
        <label class="flex items-center gap-1">
          识别第
          <input v-model.number="upload.pdfPages[upload.currentFile.name]" type="number" min="1" step="1" placeholder="1"
            :aria-label="`${upload.currentFile.name} 识别页码`" class="w-14 rounded border border-line px-1 py-1 text-center">
          页
        </label>
        <button type="button" class="rounded bg-accent px-3 py-1.5 font-semibold text-white disabled:opacity-50"
          :disabled="upload.recognizeDisabled"
          @click="upload.currentFile && upload.requestRecognition(upload.currentFile)">确认页码并识别</button>
      </div>
      <div v-if="upload.uploadError" role="alert" class="rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-2.5 text-xs text-[#9e3a3a]">
        {{ upload.uploadError }}
      </div>
      <div v-if="upload.parseError" role="alert" class="flex items-start gap-2 rounded-xl border border-[#f5d8d8] bg-[#fff5f5] p-3 text-xs text-[#9e3a3a]">
        <AppIcon name="warning" size="4" class="mt-0.5 shrink-0" />
        <span>{{ upload.parseError }}</span>
      </div>
      <button v-if="upload.canResumeTracking" type="button" data-testid="resume-recognition-tracking"
        class="self-start text-xs font-semibold text-accent-ink underline" @click="upload.resumeRecognition">
        继续查询识别进度
      </button>
      <slot name="result-actions" />
    </template>
  </div>
</template>
