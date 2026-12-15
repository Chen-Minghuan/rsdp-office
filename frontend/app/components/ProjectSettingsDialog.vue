<script setup lang="ts">
import { authEnabled, useAuth } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import type { SpaceStructure, SpaceStructureDraft } from '~/types/workspace'
import {
  mergeParsedDraft,
  toDraftStructure,
  toSpaceStructurePayload,
  validateDraftStructure,
  type DraftStructure,
} from '~/utils/spaceStructureDraft'

const emit = defineEmits<{ close: [] }>()
const workspace = useWorkspaceStore()
const auth = useAuth()
const project = workspace.currentProject
const canEdit = computed(() => !workspace.currentProject?.auditView && (!authEnabled
  || auth.user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, auth.user.value?.userId).includes('EDIT')))

const projectName = ref(project?.projectName || '')
const draft = ref<DraftStructure>(toDraftStructure(
  workspace.spaceStructureProjectId === project?.projectId ? workspace.spaceStructure : null,
  project?.floors ?? [],
))
const loading = ref(false)
const loadError = ref('')
const saving = ref(false)
const uploadBusy = ref(false)
const error = ref('')
const busy = computed(() => saving.value || uploadBusy.value)

function errorMessage(cause: unknown, fallback: string) {
  if (cause instanceof Error && cause.message) return cause.message
  const data = (cause as { data?: { message?: string } } | null)?.data
  return data?.message || fallback
}

async function reloadStructure() {
  const current = workspace.currentProject
  if (!current) {
    loadError.value = '请先选择项目'
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    const structure: SpaceStructure | null = await workspace.loadSpaceStructure(current.projectId, true)
    if (!structure) {
      loadError.value = workspace.spaceStructureError || '空间结构加载失败'
      return
    }
    draft.value = toDraftStructure(structure, current.floors)
  } finally {
    loading.value = false
  }
}

onMounted(() => { void reloadStructure() })

function closeDialog() {
  if (busy.value) return
  emit('close')
}

function applyParsed(parsed: SpaceStructureDraft) {
  draft.value = mergeParsedDraft(draft.value, parsed)
}

async function save() {
  if (!canEdit.value || busy.value || loading.value || loadError.value) return
  error.value = ''
  const trimmedName = projectName.value.trim()
  if (!trimmedName) {
    error.value = '请输入项目名称'
    return
  }
  const validation = validateDraftStructure(draft.value)
  if (validation) {
    error.value = validation
    return
  }
  const current = workspace.currentProject
  if (!current) {
    error.value = '请先选择项目'
    return
  }
  saving.value = true
  try {
    if (trimmedName !== current.projectName) await workspace.updateProjectName(current.projectId, trimmedName)
    await workspace.saveSpaceStructure(current.projectId, toSpaceStructurePayload(draft.value, current.projectId))
    await workspace.refreshProjects()
    const floors = workspace.currentProject?.floors ?? []
    if (floors.length && !floors.some(floor => floor.floorId === workspace.currentFloorId)) {
      await workspace.activateFloor(floors[0]!.floorId)
    }
    emit('close')
  } catch (cause) {
    error.value = errorMessage(cause, '项目信息保存失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="space-dialog-backdrop" data-testid="space-structure-dialog-backdrop" @click.self="closeDialog">
      <form class="space-dialog" data-testid="space-structure-dialog" @submit.prevent="save">
        <header class="dialog-head">
          <h2>编辑项目与楼层</h2>
          <button type="button" class="head-close" aria-label="关闭项目编辑" :disabled="busy" @click="closeDialog">
            <AppIcon name="close" size="5" />
          </button>
        </header>

        <div class="dialog-body">
          <div class="top-grid">
            <div class="project-field">
              <p class="project-caption">{{ projectName || '项目' }}</p>
              <label class="field-label">项目名称
                <input v-model="projectName" :disabled="!canEdit || saving" maxlength="200" class="name-input" aria-label="编辑项目名称">
              </label>
              <p class="field-hint">修改楼层名称不会改变楼层 ID；删除楼层会在保存后同时删除该楼层设计数据。</p>
            </div>
            <SpaceStructureUploadPanel
              :project-id="project?.projectId || ''"
              :can-edit="canEdit"
              :saving="saving"
              @parsed="applyParsed"
              @busy="uploadBusy = $event"
            />
          </div>

          <p v-if="loading" class="tree-hint">正在读取空间结构…</p>
          <p v-else-if="loadError" class="alert" role="alert">
            {{ loadError }}
            <button type="button" class="retry-btn" @click="reloadStructure">重试</button>
          </p>
          <SpaceStructureTreeEditor v-else v-model:draft="draft" :can-edit="canEdit" :saving="saving" />
        </div>

        <footer class="dialog-foot">
          <p v-if="error" class="alert foot-alert" role="alert">{{ error }}</p>
          <div class="foot-actions">
            <button type="button" class="cancel-btn" :disabled="busy" @click="closeDialog">关闭</button>
            <button type="submit" class="save-btn" :disabled="!canEdit || busy || loading || Boolean(loadError)">
              {{ saving ? '保存中…' : '保存' }}
            </button>
          </div>
        </footer>
      </form>
    </div>
  </Teleport>
</template>

<style scoped>
.space-dialog-backdrop { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, .35); }
.space-dialog { display: flex; flex-direction: column; width: min(1120px, 100%); max-height: calc(100vh - 32px); overflow: hidden; border-radius: 10px; background: #fff; box-shadow: 0 24px 60px rgba(0, 0, 0, .25); color: #2f2a2f; }
.dialog-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 18px; background: #7733a2; color: #fff; }
.dialog-head h2 { margin: 0; font-size: 18px; font-weight: 700; }
.head-close { display: inline-flex; border: 0; background: transparent; color: #fff; cursor: pointer; }
.dialog-body { display: flex; flex-direction: column; gap: 12px; min-height: 0; overflow-y: auto; padding: 16px 22px; }
.top-grid { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
.project-caption { margin: 0 0 10px; color: #8d8a8a; font-size: 20px; }
.field-label { display: grid; gap: 6px; font-size: 12px; font-weight: 600; color: #5f5765; }
.field-hint { margin: 8px 0 0; font-size: 11px; line-height: 1.6; color: #8d8a8a; }
.name-input { min-width: 0; padding: 8px 10px; border: 1px solid #e4e0e2; border-radius: 6px; background: #fff; font: inherit; font-size: 13px; color: #2f2a2f; outline: none; }
.name-input:focus { border-color: #9a5ac2; }
.tree-hint { margin: 0; padding: 16px 4px; color: #8d8a8a; font-size: 12px; }
.alert { margin: 0; padding: 8px 10px; border: 1px solid #f3c4bd; border-radius: 6px; background: #fdf2f0; color: #a13427; font-size: 12px; }
.retry-btn { border: 0; background: transparent; color: #6b3d92; font: inherit; cursor: pointer; }
.dialog-foot { display: flex; flex-direction: column; gap: 8px; padding: 12px 22px 16px; border-top: 1px solid #ece8ec; }
.foot-alert { align-self: flex-start; }
.foot-actions { display: flex; justify-content: flex-end; align-items: center; gap: 12px; }
.cancel-btn { padding: 8px 20px; border: 1px solid #ddd6e1; border-radius: 999px; background: #fff; font-size: 13px; cursor: pointer; }
.save-btn { min-width: 150px; padding: 10px 28px; border: 0; border-radius: 999px; background: #7733a2; color: #fff; font-size: 14px; font-weight: 700; cursor: pointer; }
.save-btn:not(:disabled):hover { background: #642a8a; }
input:disabled, button:disabled { opacity: .55; cursor: not-allowed; }
@media (max-width: 900px) {
  .top-grid { grid-template-columns: 1fr; }
}
</style>
