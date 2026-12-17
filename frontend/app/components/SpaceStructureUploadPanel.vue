<script setup lang="ts">
import type { SpaceStructureDraft } from '~/types/workspace'

const props = defineProps<{
  projectId: string
  canEdit: boolean
  saving: boolean
}>()
const emit = defineEmits<{
  (event: 'parsed', draft: SpaceStructureDraft): void
  (event: 'busy', busy: boolean): void
}>()

const fileInput = ref<HTMLInputElement | null>(null)
const selectedFile = ref<File | null>(null)
const inspectLoading = ref(false)
const pdfPageCount = ref(0)
const pageStart = ref(1)
const pageEnd = ref(1)
const parsing = ref(false)
const parseError = ref('')
const parseMessage = ref('')
const dragActive = ref(false)

const uploadBusy = computed(() => parsing.value || inspectLoading.value)
const showPageRange = computed(() => selectedFile.value !== null && /\.pdf$/i.test(selectedFile.value.name) && pdfPageCount.value > 3)
watch(uploadBusy, busy => emit('busy', busy), { immediate: true })

function errorMessage(cause: unknown, fallback: string) {
  if (cause instanceof Error && cause.message) return cause.message
  const data = (cause as { data?: { message?: string } } | null)?.data
  return data?.message || fallback
}

function chooseFile() {
  if (!props.canEdit || uploadBusy.value || props.saving) return
  fileInput.value?.click()
}

function resetParseFeedback() {
  parseError.value = ''
  parseMessage.value = ''
}

async function handleSelectedFile(file: File | null | undefined) {
  if (!file || !props.canEdit) return
  resetParseFeedback()
  if (!/\.(pdf|doc|docx)$/i.test(file.name)) {
    selectedFile.value = null
    pdfPageCount.value = 0
    parseError.value = '仅支持 PDF、DOC、DOCX 文件'
    return
  }
  selectedFile.value = file
  pdfPageCount.value = 0
  pageStart.value = 1
  pageEnd.value = 1
  if (/\.pdf$/i.test(file.name)) {
    inspectLoading.value = true
    try {
      const result = await useWorkspaceApi().inspectSpaceDocument(props.projectId, file)
      if (selectedFile.value !== file) return
      pdfPageCount.value = result.pageCount
      pageStart.value = 1
      pageEnd.value = Math.max(1, result.pageCount)
    } catch (cause) {
      parseError.value = errorMessage(cause, '无法读取 PDF 页数')
    } finally {
      inspectLoading.value = false
    }
  }
}

function onFileInputChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  void handleSelectedFile(file)
}

function onDrop(event: DragEvent) {
  dragActive.value = false
  if (!props.canEdit || uploadBusy.value || props.saving) return
  void handleSelectedFile(event.dataTransfer?.files?.[0])
}

async function parseDocument() {
  if (!props.canEdit || !selectedFile.value || uploadBusy.value || props.saving) return
  resetParseFeedback()
  let pages: string | undefined
  if (showPageRange.value) {
    const start = Number(pageStart.value)
    const end = Number(pageEnd.value)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > pdfPageCount.value || start > end) {
      parseError.value = `请输入 1 至 ${pdfPageCount.value} 之间的有效页码范围`
      return
    }
    pages = `${start}-${end}`
  }
  parsing.value = true
  try {
    const parsed = await useWorkspaceApi().parseSpaceDocument(props.projectId, selectedFile.value, pages)
    emit('parsed', parsed)
    parseMessage.value = 'AI 解析完成，请检查并调整楼层、功能分区和空间后点击保存'
  } catch (cause) {
    parseError.value = errorMessage(cause, 'AI 解析失败，请稍后重试')
  } finally {
    parsing.value = false
  }
}
</script>

<template>
  <div>
    <div
      class="upload-card"
      :class="{ dragging: dragActive, disabled: !canEdit || uploadBusy || saving }"
      @click="chooseFile"
      @dragover.prevent="dragActive = true"
      @dragleave.prevent="dragActive = false"
      @drop.prevent="onDrop"
    >
      <input ref="fileInput" type="file" accept=".pdf,.doc,.docx" class="hidden-input" aria-label="上传空间结构文档" data-testid="space-upload-input" :disabled="!canEdit || uploadBusy || saving" @change="onFileInputChange">
      <strong>点击或拖放上传文件</strong>
      <small>支持 PDF、DOC、DOCX</small>
      <p v-if="selectedFile" class="selected-file">{{ selectedFile.name }}<template v-if="pdfPageCount">（共 {{ pdfPageCount }} 页）</template></p>
      <p v-else-if="inspectLoading" class="selected-file">正在读取文档…</p>
      <div v-if="showPageRange" class="page-range" @click.stop>
        <span>第</span>
        <input v-model.number="pageStart" type="number" min="1" :max="pdfPageCount" aria-label="起始页码">
        <span>至</span>
        <input v-model.number="pageEnd" type="number" min="1" :max="pdfPageCount" aria-label="结束页码">
        <span>页</span>
      </div>
      <button type="button" class="parse-btn" data-testid="space-parse-button" :disabled="!canEdit || !selectedFile || uploadBusy || saving" @click.stop="parseDocument">
        {{ parsing ? '正在解析…' : 'AI 解析' }}
      </button>
    </div>
    <p v-if="parseError" class="alert" role="alert">{{ parseError }}</p>
    <p v-if="parseMessage" class="success-line" role="status">{{ parseMessage }}</p>
  </div>
</template>

<style scoped>
.upload-card { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; min-height: 128px; padding: 16px; border: 1px dashed #cfc6d6; border-radius: 10px; background: #faf8fc; text-align: center; cursor: pointer; }
.upload-card.dragging { border-color: #7733a2; background: #f3eaf9; }
.upload-card.disabled { cursor: not-allowed; }
.upload-card strong { font-size: 14px; }
.upload-card small { font-size: 11px; color: #8d8a8a; }
.hidden-input { position: absolute; width: 1px; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }
.selected-file { margin: 2px 0 0; font-size: 12px; color: #5f5765; word-break: break-all; }
.page-range { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #5f5765; }
.page-range input { width: 54px; padding: 4px 6px; border: 1px solid #d9d2dd; border-radius: 5px; font-size: 12px; text-align: center; }
.parse-btn { margin-top: 6px; padding: 6px 18px; border: 0; border-radius: 999px; background: #ebe4f2; color: #5b2a80; font-size: 12px; font-weight: 700; cursor: pointer; }
.parse-btn:not(:disabled):hover { background: #ded1eb; }
.alert { margin: 8px 0 0; padding: 8px 10px; border: 1px solid #f3c4bd; border-radius: 6px; background: #fdf2f0; color: #a13427; font-size: 12px; }
.success-line { margin: 8px 0 0; font-size: 12px; color: #2f7a55; }
input:disabled, button:disabled { opacity: .55; cursor: not-allowed; }
@media (max-width: 900px) {
  .upload-card { min-height: 96px; }
}
</style>
