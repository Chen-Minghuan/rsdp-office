<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { cycleMatchIndex, matchingRequirementIndexes, parseRequirementPoints, replaceRequirementPoint, splitRequirementHighlights } from '~/utils/requirementSearch'

const workspace = useWorkspaceStore()
const auth = useAuth()
const { isCollapsed, togglePanel } = useSidebarPanels()
const requirementsCollapsed = computed(() => isCollapsed('requirements'))
const canEdit = computed(() => !workspace.currentProject?.auditView && (!authEnabled || auth.user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT')))
const canChange = computed(() => canEdit.value && !auth.sessionChangePending.value)

const showEdit = ref(false)
const showEntry = ref(false)
const searchOpen = ref(false)
const keyword = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const sectionRef = ref<HTMLElement | null>(null)
const bodyRef = ref<HTMLElement | null>(null)
const currentMatchIndex = ref(0)
const editingIndex = ref<number | null>(null)
const editDraft = ref('')
const savingEdit = ref(false)
const editError = ref('')

const attachmentState = computed(() => {
  const state = workspace.requirementAttachmentStates[workspace.currentProjectId]
  if (!auth.sessionChangePending.value && state?.sessionGeneration === auth.sessionGeneration.value) return state
})
const attachmentBusy = computed(() => Boolean(attachmentState.value?.operation))
const attachmentErrors = computed(() => [attachmentState.value?.listError, attachmentState.value?.actionError]
  .filter((message): message is string => Boolean(message)))
const rawRequirementsText = computed(() => workspace.currentProject?.customerRequirements || '')
const requirementsText = computed(() => rawRequirementsText.value.trim())
const filterText = computed(() => keyword.value.trim())
const requirementPoints = computed(() => parseRequirementPoints(rawRequirementsText.value))
const items = computed(() => requirementPoints.value.map((text, index) => ({ text, index })))
const matchIndexes = computed(() => matchingRequirementIndexes(requirementPoints.value, keyword.value))
const currentMatch = computed(() => matchIndexes.value.length
  ? matchIndexes.value[cycleMatchIndex(currentMatchIndex.value, matchIndexes.value.length, 0)]
  : null)

function loadAttachments() {
  if (workspace.currentProject) void workspace.loadRequirementAttachments(workspace.currentProject.projectId)
}

onMounted(loadAttachments)
watch(auth.sessionGeneration, () => {
  editingIndex.value = null
  editDraft.value = ''
  editError.value = ''
  loadAttachments()
})
watch(() => workspace.currentProject?.projectId, () => {
  editingIndex.value = null
  editDraft.value = ''
  editError.value = ''
  currentMatchIndex.value = 0
})

function currentEditInput() {
  return sectionRef.value?.querySelector<HTMLTextAreaElement>('.req-edit-input') ?? null
}

function startEdit(item: { text: string, index: number }) {
  if (!canChange.value || savingEdit.value || editingIndex.value === item.index) return
  editError.value = ''
  editingIndex.value = item.index
  editDraft.value = item.text
  nextTick(() => {
    currentEditInput()?.focus()
    resizeEdit()
    currentEditInput()?.select()
  })
}

function cancelEdit() {
  if (savingEdit.value) return
  editingIndex.value = null
  editDraft.value = ''
  editError.value = ''
}

function resizeEdit() {
  const input = currentEditInput()
  if (!input) return
  input.style.height = 'auto'
  input.style.height = `${input.scrollHeight}px`
}

async function saveEdit(item: { text: string, index: number }) {
  if (editingIndex.value !== item.index || savingEdit.value) return
  const next = editDraft.value.trim()
  if (next === item.text) {
    editingIndex.value = null
    editDraft.value = ''
    editError.value = ''
    return
  }
  if (!next) {
    editError.value = '需求要点不能为空'
    return
  }
  if (next.length > 500) {
    editError.value = '需求要点不能超过 500 个字符'
    return
  }
  const project = workspace.currentProject
  if (!project) return
  const updatedText = replaceRequirementPoint(rawRequirementsText.value, item.index, next)
  if (updatedText === null) {
    editError.value = '需求要点已变化，请重新编辑'
    return
  }
  savingEdit.value = true
  editError.value = ''
  try {
    await workspace.updateRequirements(updatedText, project.projectId)
    editingIndex.value = null
    editDraft.value = ''
    void nextTick(scrollToCurrentMatch)
  } catch (cause) {
    editError.value = cause instanceof Error ? cause.message : '需求要点保存失败'
    void nextTick(() => currentEditInput()?.focus())
  } finally {
    savingEdit.value = false
  }
}

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) nextTick(() => searchInput.value?.focus())
  else {
    keyword.value = ''
    currentMatchIndex.value = 0
  }
}

function scrollToCurrentMatch() {
  const index = currentMatch.value
  if (index === null) return
  bodyRef.value?.querySelector<HTMLElement>(`[data-req-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
}

function moveMatch(delta: number) {
  const count = matchIndexes.value.length
  if (count <= 1) return
  currentMatchIndex.value = cycleMatchIndex(currentMatchIndex.value, count, delta)
  void nextTick(scrollToCurrentMatch)
}

watch([filterText, () => requirementPoints.value.join('\n')], () => {
  currentMatchIndex.value = 0
  void nextTick(scrollToCurrentMatch)
})

function openEdit() {
  if (!canChange.value) return
  showEdit.value = true
}

function openEntry() {
  if (!canChange.value) return
  showEntry.value = true
}
</script>

<template>
  <section ref="sectionRef" class="req-section flex min-h-0 min-w-0 flex-col" data-testid="project-requirements-section" aria-label="项目需求">
    <div class="bar req-bar flex flex-none items-center justify-between">
      <h2 class="bar-title">项目需求</h2>
      <span class="bar-icons">
        <button type="button" class="bar-icon-btn" aria-label="搜索项目需求" title="搜索项目需求" @click="toggleSearch">
          <svg viewBox="0 0 20 20"><circle cx="9" cy="8.2" r="4.9" /><line x1="12.6" y1="11.8" x2="16.6" y2="15.6" /><line x1="4.2" y1="17.2" x2="9.2" y2="17.2" /></svg>
        </button>
        <button type="button" class="bar-icon-btn" aria-label="编辑项目需求" title="编辑项目需求" :disabled="!canChange" @click="openEdit">
          <svg viewBox="0 0 20 20"><path d="M12.7 4.1l2.9 2.9L7 15.6l-3.7.9.9-3.7L12.7 4.1z" /><line x1="5" y1="17.4" x2="15.2" y2="17.4" /></svg>
        </button>
        <button type="button" class="bar-icon-btn" aria-label="上传需求附件" title="项目需求录入（上传文件并AI解析）" :disabled="!canChange || attachmentBusy" @click="openEntry">
          <svg viewBox="0 0 20 20"><path d="M15.4 6.9A6.3 6.3 0 1 1 4.6 6.9" /><line x1="10" y1="14.2" x2="10" y2="4.2" /><path d="M6.9 7.1L10 4l3.1 3.1" /></svg>
        </button>
        <SidebarPanelToggle :collapsed="requirementsCollapsed" label="项目需求" :has-actions="true" @toggle="togglePanel('requirements')" />
      </span>
    </div>
    <label v-if="searchOpen" class="req-search flex flex-none items-center">
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.2" /><line x1="12.5" y1="12.5" x2="17" y2="17" /></svg>
      <input ref="searchInput" v-model="keyword" type="search" class="min-w-0 flex-1 bg-transparent text-xs outline-none" aria-label="筛选需求要点" placeholder="搜索需求">
      <span v-if="filterText" class="match-count" data-testid="requirement-match-count">{{ matchIndexes.length ? cycleMatchIndex(currentMatchIndex, matchIndexes.length, 0) + 1 : 0 }}/{{ matchIndexes.length }}</span>
      <button type="button" class="match-nav" aria-label="上一个匹配" title="上一个匹配" :disabled="matchIndexes.length <= 1" @click.prevent="moveMatch(-1)">↑</button>
      <button type="button" class="match-nav" aria-label="下一个匹配" title="下一个匹配" :disabled="matchIndexes.length <= 1" @click.prevent="moveMatch(1)">↓</button>
    </label>
    <div ref="bodyRef" class="req-body min-h-0 flex-1 overflow-y-auto">
      <p v-if="!workspace.currentProject" class="req-empty">暂无项目需求</p>
      <template v-else>
        <template v-if="items.length">
          <p v-if="filterText && !matchIndexes.length" class="req-empty" data-testid="requirement-search-empty">没有匹配的需求</p>
          <div class="checklist" data-testid="requirement-checklist-list">
            <div
              v-for="item in items"
              :key="item.index"
              class="req-item"
              :class="{ editing: editingIndex === item.index, 'current-match': item.index === currentMatch }"
              :data-req-index="item.index"
              data-testid="requirement-checklist-item"
              @click="startEdit(item)"
            >
              <template v-if="editingIndex === item.index">
                <textarea
                  v-model="editDraft"
                  class="req-edit-input"
                  rows="1"
                  maxlength="500"
                  :aria-label="`编辑需求要点 ${item.index + 1}`"
                  :disabled="savingEdit"
                  @click.stop
                  @input="resizeEdit"
                  @keydown.enter.exact.prevent="saveEdit(item)"
                  @keydown.shift.enter.stop
                  @keydown.esc.prevent="cancelEdit"
                  @blur="saveEdit(item)"
                ></textarea>
              </template>
              <span v-else class="req-text">{{ item.index + 1 }}. <template v-for="(part, partIndex) in splitRequirementHighlights(item.text, keyword)" :key="partIndex"><mark v-if="part.match" class="req-highlight">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span>
            </div>
          </div>
          <p v-if="editError" class="req-error" role="alert">{{ editError }}</p>
        </template>
        <p v-else-if="filterText" class="req-empty">没有匹配的需求</p>
        <div v-else-if="requirementsText" class="req-raw">{{ requirementsText }}</div>
        <p v-else class="req-empty">暂无项目需求，点击编辑填写</p>
        <p v-if="attachmentBusy" class="req-loading" role="status">{{ attachmentState?.operation === 'upload' ? '附件上传中…' : '正在删除附件…' }}</p>
        <p v-for="(message, index) in attachmentErrors" :key="index" class="req-error" role="alert">{{ message }}</p>
      </template>
    </div>
    <CustomerRequirementsDialog v-if="showEdit" :readonly="!canEdit" @close="showEdit = false" />
    <ProjectRequirementsEntryDialog
      v-if="showEntry"
      :project-id="workspace.currentProjectId"
      :project-name="workspace.currentProjectName"
      :initial-requirements="workspace.currentProject?.customerRequirements || ''"
      @close="showEntry = false"
    />
  </section>
</template>

<style scoped>
.req-section { background: #f9f6f6; }
.req-section.is-collapsed > :not(.bar) { display: none; }
.req-section.is-collapsed .bar-icon-btn { display: none; }
.bar { height: 36px; padding: 0 12px 0 15px; background: #7733a2; }
.req-bar { height: 34px; padding: 0 10px 0 15px; }
.bar-title { color: #fff; font-size: 18px; font-weight: 700; letter-spacing: .6px; line-height: 1; }
.bar-icons { display: flex; align-items: center; gap: 8px; }
.bar-icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; background: transparent; color: #fff; cursor: pointer; }
.bar-icon-btn:disabled { opacity: .45; cursor: not-allowed; }
.bar-icon-btn svg { width: 16px; height: 16px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.req-search { margin: 6px 12px 4px; height: 28px; gap: 6px; padding: 0 9px; background: #fff; border: 1px solid #e5e2e2; border-radius: 5px !important; }
.req-search > svg { width: 13px; height: 13px; flex: none; stroke: #8d8a8a; fill: none; stroke-width: 1.8; stroke-linecap: round; }
.req-search input { font-size: 12px; color: #232327; }
.req-search input::placeholder { color: #8d8a8a; }
.match-count { flex: none; color: #7d767d; font-size: 10px; white-space: nowrap; }
.match-nav { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 1px solid #d8d2dc; border-radius: 4px !important; background: #fff; color: #5f5765; font-size: 11px; line-height: 1; cursor: pointer; }
.match-nav:not(:disabled):hover { border-color: #b79bcd; background: #f4eef9; color: #5b2a80; }
.match-nav:disabled { opacity: .4; cursor: not-allowed; }
.req-body { scrollbar-width: thin; scrollbar-color: #d8d5d5 transparent; }
.checklist { padding: 9px 12px 10px 14px; }
.req-item { display: flex; align-items: flex-start; width: 100%; margin-bottom: 4px; padding: 2px 4px; border-radius: 4px !important; background: transparent; font-size: 13.5px; line-height: 1.36; color: #26262b; text-align: left; cursor: text; }
.req-item:hover { background: #f5f1f7; }
.req-item.current-match { margin-left: -4px; background: #f1e7f9; }
.req-item.editing { padding: 0; background: transparent; }
.req-highlight { padding: 0; border-radius: 2px; background: #ffe6a3; color: inherit; font: inherit; }
.req-edit-input { width: 100%; min-height: 22px; resize: none; padding: 2px 4px; border: 1px solid #9a5ac2; border-radius: 4px !important; background: #fff; color: #26262b; font: inherit; font-size: 13.5px; line-height: 1.36; outline: none; overflow: hidden; }
.req-text { min-width: 0; overflow-wrap: anywhere; }
.req-raw { padding: 10px 14px; font-size: 13px; line-height: 1.5; color: #4d4852; white-space: pre-wrap; overflow-wrap: anywhere; }
.req-empty, .req-loading { padding: 8px 14px; font-size: 12px; color: #8d8a8a; }
.req-error { padding: 4px 14px 0; font-size: 11px; line-height: 1.4; color: #b42318; overflow-wrap: anywhere; }
</style>
