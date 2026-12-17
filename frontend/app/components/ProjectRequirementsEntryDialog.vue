<script setup lang="ts">
import type { WorkspaceRequirementAttachment } from '~/types/workspace'

const props = defineProps<{
  projectId: string
  projectName: string
  initialRequirements: string
}>()
const emit = defineEmits<{ close: [] }>()
const workspace = useWorkspaceStore()
const auth = useAuth()
const api = useWorkspaceApi()

const existingAttachments = ref<WorkspaceRequirementAttachment[]>([])
const removedIds = ref<string[]>([])
const stagedFiles = ref<Array<{ key: string; file: File }>>([])
const requirements = ref(props.initialRequirements || '')
const loadingFiles = ref(false)
const analyzing = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const dragActive = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
let stagedSequence = 0

const busy = computed(() => loadingFiles.value || analyzing.value || saving.value)
const visibleExisting = computed(() => existingAttachments.value.filter(item => !removedIds.value.includes(item.attachmentId)))
const fileCount = computed(() => visibleExisting.value.length + stagedFiles.value.length)

function errorMessage(cause: unknown, fallback: string) {
  if (cause instanceof Error && cause.message) return cause.message
  const data = (cause as { data?: { message?: string } } | null)?.data
  return data?.message || fallback
}

onMounted(async () => {
  loadingFiles.value = true
  try {
    await workspace.loadRequirementAttachments(props.projectId, true)
    const state = workspace.requirementAttachmentStates[props.projectId]
    if (state?.listError) error.value = state.listError
    existingAttachments.value = [...(state?.items ?? [])]
  } finally {
    loadingFiles.value = false
  }
})

function closeDialog() {
  if (busy.value) return
  emit('close')
}

function chooseFiles() {
  if (!busy.value) fileInput.value?.click()
}

function addFiles(files: File[]) {
  if (!files.length || busy.value) return
  error.value = ''
  notice.value = ''
  let skipped = false
  for (const file of files) {
    if (!/\.(pdf|doc|docx)$/i.test(file.name)) {
      skipped = true
      continue
    }
    if (fileCount.value >= 10) {
      error.value = '每个项目最多上传 10 个需求附件'
      break
    }
    stagedFiles.value.push({ key: `staged-${++stagedSequence}`, file })
  }
  if (skipped) error.value = '仅支持 PDF、DOC、DOCX 文件'
}

function onFileInputChange(event: Event) {
  const target = event.target as HTMLInputElement
  const files = Array.from(target.files || [])
  target.value = ''
  addFiles(files)
}

function onDrop(event: DragEvent) {
  dragActive.value = false
  addFiles(Array.from(event.dataTransfer?.files || []))
}

function removeExisting(attachmentId: string) {
  if (busy.value) return
  if (!removedIds.value.includes(attachmentId)) removedIds.value = [...removedIds.value, attachmentId]
  notice.value = ''
}

function removeStaged(key: string) {
  if (busy.value) return
  stagedFiles.value = stagedFiles.value.filter(item => item.key !== key)
  notice.value = ''
}

async function analyze() {
  if (busy.value) return
  error.value = ''
  notice.value = ''
  if (!fileCount.value) {
    error.value = '请先上传文件后再进行AI解析'
    return
  }
  if (auth.sessionChangePending.value) {
    error.value = '登录账号已变化，请刷新页面后重试'
    return
  }
  analyzing.value = true
  try {
    const result = await api.analyzeRequirementAttachments(
      props.projectId,
      stagedFiles.value.map(item => item.file),
      visibleExisting.value.map(item => item.attachmentId),
    )
    requirements.value = result.conclusion
    notice.value = 'AI 解析完成，可手动修改结论后保存'
  } catch (cause) {
    error.value = errorMessage(cause, 'AI 解析失败，请稍后重试')
  } finally {
    analyzing.value = false
  }
}

async function save() {
  if (busy.value) return
  error.value = ''
  notice.value = ''
  const text = requirements.value.trim()
  if (text.length > 4000) {
    error.value = '项目需求不能超过 4000 字'
    return
  }
  if (auth.sessionChangePending.value) {
    error.value = '登录账号已变化，请刷新页面后重试'
    return
  }
  saving.value = true
  try {
    while (removedIds.value.length) {
      const attachmentId = removedIds.value[0]!
      await api.deleteRequirementAttachment(props.projectId, attachmentId)
      existingAttachments.value = existingAttachments.value.filter(item => item.attachmentId !== attachmentId)
      removedIds.value = removedIds.value.slice(1)
    }
    while (stagedFiles.value.length) {
      const staged = stagedFiles.value[0]!
      const change = await api.uploadRequirementAttachment(props.projectId, staged.file)
      existingAttachments.value = [...existingAttachments.value, change.attachment]
      stagedFiles.value = stagedFiles.value.slice(1)
    }
    const unchanged = text === (props.initialRequirements || '').trim()
    if (!unchanged) await workspace.updateRequirements(text, props.projectId)
    await workspace.loadRequirementAttachments(props.projectId, true)
    emit('close')
  } catch (cause) {
    error.value = errorMessage(cause, '项目需求保存失败')
    await workspace.loadRequirementAttachments(props.projectId, true).catch(() => undefined)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="req-entry-backdrop" data-testid="requirements-entry-dialog-backdrop" @click.self="closeDialog">
      <form class="req-entry-dialog" data-testid="requirements-entry-dialog" @submit.prevent="save">
        <header class="entry-head">
          <h2>项目需求录入</h2>
          <button type="button" class="head-close" aria-label="关闭项目需求录入" :disabled="busy" @click="closeDialog">
            <AppIcon name="close" size="4" />
          </button>
        </header>
        <div class="entry-body">
          <p class="project-name">{{ projectName }}</p>
          <div class="entry-top">
            <div class="analyze-column">
              <button type="button" class="analyze-btn" data-testid="requirement-analyze-button" :disabled="busy || !fileCount" @click="analyze">
                {{ analyzing ? 'AI 解析中…' : 'AI 解析' }}
              </button>
            </div>
            <section class="file-panel" aria-label="已上传文件">
              <h3>已上传文件</h3>
              <p v-if="loadingFiles" class="file-hint">正在读取文件…</p>
              <p v-else-if="!fileCount" class="file-hint">暂无文件</p>
              <div v-else class="file-list">
                <div v-for="attachment in visibleExisting" :key="attachment.attachmentId" class="file-row" data-testid="requirement-entry-existing-file">
                  <span class="file-type">{{ attachment.fileType.toUpperCase() }}</span>
                  <span class="file-name" :title="attachment.fileName">{{ attachment.fileName }}</span>
                  <span v-if="attachment.parseStatus === 'FAILED'" class="file-failed" title="附件解析失败">解析失败</span>
                  <button type="button" class="remove-btn" :disabled="busy" :aria-label="`删除文件 ${attachment.fileName}`" @click="removeExisting(attachment.attachmentId)">
                    <AppIcon name="trash" size="3" />
                  </button>
                </div>
                <div v-for="staged in stagedFiles" :key="staged.key" class="file-row" data-testid="requirement-entry-staged-file">
                  <span class="file-type">{{ staged.file.name.split('.').at(-1)?.toUpperCase() }}</span>
                  <span class="file-name" :title="staged.file.name">{{ staged.file.name }}</span>
                  <span class="file-pending">待保存</span>
                  <button type="button" class="remove-btn" :disabled="busy" :aria-label="`删除文件 ${staged.file.name}`" @click="removeStaged(staged.key)">
                    <AppIcon name="trash" size="3" />
                  </button>
                </div>
              </div>
            </section>
            <section
              class="upload-zone"
              :class="{ dragging: dragActive, disabled: busy }"
              role="button"
              tabindex="0"
              aria-label="上传需求文件"
              @click="chooseFiles"
              @keydown.enter.prevent="chooseFiles"
              @keydown.space.prevent="chooseFiles"
              @dragover.prevent="dragActive = true"
              @dragleave.prevent="dragActive = false"
              @drop.prevent="onDrop"
            >
              <input ref="fileInput" type="file" accept=".pdf,.doc,.docx" multiple class="hidden-input" aria-label="选择需求文件" :disabled="busy" @change="onFileInputChange">
              <strong>点击或拖放上传文件</strong>
              <small>支持 PDF、DOC、DOCX</small>
              <span v-if="stagedFiles.length" class="pending-count">待保存 {{ stagedFiles.length }} 个</span>
            </section>
          </div>
          <p v-if="error" class="entry-alert" role="alert">{{ error }}</p>
          <p v-if="notice" class="entry-notice" role="status">{{ notice }}</p>
          <textarea
            v-model="requirements"
            class="conclusion-input"
            maxlength="4000"
            aria-label="解析后的结论"
            placeholder="解析后的结论，可手动修改"
            :disabled="saving"
          ></textarea>
        </div>
        <footer class="entry-foot">
          <button type="submit" class="save-btn" :disabled="busy">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </footer>
      </form>
    </div>
  </Teleport>
</template>

<style scoped>
.req-entry-backdrop { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 18px; background: rgba(0, 0, 0, .28); }
.req-entry-dialog { display: flex; flex-direction: column; width: min(1120px, 100%); height: min(760px, calc(100vh - 36px)); overflow: hidden; border-radius: 8px; background: #fff; box-shadow: 0 22px 55px rgba(0, 0, 0, .25); color: #2f2a2f; }
.entry-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; background: #7733a2; color: #fff; }
.entry-head h2 { margin: 0; font-size: 17px; font-weight: 700; }
.head-close { display: inline-flex; border: 0; background: transparent; color: #fff; cursor: pointer; }
.entry-body { display: flex; flex-direction: column; gap: 10px; flex: 1; min-height: 0; padding: 14px 20px; }
.project-name { margin: 0; color: #8d8a8a; font-size: 19px; }
.entry-top { display: grid; grid-template-columns: 190px minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: stretch; }
.analyze-column { display: flex; align-items: flex-end; }
.analyze-btn { width: 100%; padding: 7px 12px; border: 0; border-radius: 999px; background: #e9e1f3; color: #5b2a80; font-size: 12px; font-weight: 700; cursor: pointer; }
.analyze-btn:not(:disabled):hover { background: #dcd0eb; }
.file-panel, .upload-zone { min-height: 126px; border: 1px solid #d9d5d9; background: #fff; }
.file-panel { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; overflow: hidden; }
.file-panel h3 { margin: 0; font-size: 13px; font-weight: 700; color: #1f1f23; }
.file-hint { margin: 8px 0 0; color: #8d8a8a; font-size: 11px; }
.file-list { display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow-y: auto; }
.file-row { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 11px; color: #4d4852; }
.file-type { flex: none; padding: 1px 4px; border-radius: 3px; background: #f3eff7; color: #6b3d92; font-size: 9px; font-weight: 700; }
.file-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file-failed { flex: none; color: #b42318; font-size: 10px; }
.file-pending { flex: none; color: #a3783d; font-size: 10px; }
.remove-btn { display: inline-flex; flex: none; padding: 2px; border: 0; border-radius: 4px; background: transparent; color: #9b929f; cursor: pointer; }
.remove-btn:not(:disabled):hover { background: #f3eff7; color: #5f5765; }
.upload-zone { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 12px; border-style: dashed; text-align: center; cursor: pointer; }
.upload-zone.dragging { border-color: #7733a2; background: #f5eefb; }
.upload-zone.disabled { cursor: not-allowed; opacity: .7; }
.upload-zone strong { font-size: 13px; }
.upload-zone small { font-size: 11px; color: #7d767d; }
.pending-count { font-size: 10px; color: #a3783d; }
.hidden-input { position: absolute; width: 1px; height: 1px; overflow: hidden; opacity: 0; pointer-events: none; }
.entry-alert { margin: 0; padding: 7px 10px; border: 1px solid #f3c4bd; border-radius: 6px; background: #fdf2f0; color: #a13427; font-size: 12px; }
.entry-notice { margin: 0; font-size: 12px; color: #2f7a55; }
.conclusion-input { flex: 1; min-height: 220px; width: 100%; resize: none; padding: 12px 14px; border: 1px solid #d9d5d9; border-radius: 6px; background: #fff; color: #2f2a2f; font: inherit; font-size: 13px; line-height: 1.7; outline: none; }
.conclusion-input:focus { border-color: #9a5ac2; }
.entry-foot { display: flex; justify-content: flex-end; padding: 10px 20px 14px; }
.save-btn { min-width: 148px; padding: 10px 22px; border: 0; border-radius: 999px; background: #7733a2; color: #fff; font-size: 14px; font-weight: 700; cursor: pointer; }
.save-btn:not(:disabled):hover { background: #642a8a; }
input:disabled, button:disabled, textarea:disabled { opacity: .55; cursor: not-allowed; }
@media (max-width: 820px) {
  .req-entry-dialog { height: calc(100vh - 20px); }
  .entry-top { grid-template-columns: 1fr; }
  .analyze-column { align-items: stretch; }
}
</style>
