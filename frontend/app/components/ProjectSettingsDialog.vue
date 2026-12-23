<script setup lang="ts">
import { authEnabled, useAuth } from '~/composables/useAuth'
import type { SpaceStructure, SpaceStructureDraft } from '~/types/workspace'
import { projectSettingsAccess } from '~/utils/projectPermissions'
import {
  mergeParsedDraft,
  toDraftStructure,
  toSpaceStructurePayload,
  validateDraftStructure,
  type DraftStructure,
} from '~/utils/spaceStructureDraft'

const emit = defineEmits<{ close: [] }>()
const workspace = useWorkspaceStore()
const office = useOfficeStore()
const { user } = useAuth()
const project = workspace.currentProject
const projectName = ref(project?.projectName || '')
const loadedStructure = ref<SpaceStructure | null>(
  workspace.spaceStructureProjectId === project?.projectId ? workspace.spaceStructure : null,
)
const draft = ref<DraftStructure>(toDraftStructure(loadedStructure.value, project?.floors ?? []))
const canEdit = computed(() => !authEnabled || projectSettingsAccess(workspace.currentProject, user.value).canEdit)

const loading = ref(false)
const loadError = ref('')
const initialStructureSignature = ref('')
const saving = ref(false)
const uploadBusy = ref(false)
const spacePlan = ref<{ saveChanges: () => Promise<void> } | null>(null)
const plannedFloors = computed(() => draft.value.floors.flatMap(({ floorId, floorName }) =>
  floorId ? [{ floorId, floorName }] : []))
const error = ref('')
const busy = computed(() => saving.value || uploadBusy.value)
const treeEditor = ref<{
  flushCategoryEdits: () => Promise<boolean>
} | null>(null)

watch(() => workspace.currentProjectId, (id) => {
  if (project && id !== project.projectId) emit('close')
})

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
    loadedStructure.value = structure
    draft.value = toDraftStructure(structure, current.floors)
    initialStructureSignature.value = JSON.stringify(toSpaceStructurePayload(draft.value, current.projectId, structureSaveOptions()))
  } finally {
    loading.value = false
  }
}

onMounted(() => { void reloadStructure() })

let enterSaveArmed = false
function resetEnterSave() {
  enterSaveArmed = false
}

function onFormKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) {
    resetEnterSave()
    return
  }
  if (event.defaultPrevented) return
  if (event.repeat) {
    event.preventDefault()
    return
  }

  const form = event.currentTarget as HTMLFormElement
  const target = event.target
  const canSave = canEdit.value && !busy.value && !loading.value
  if (target instanceof HTMLInputElement) {
    event.preventDefault()
    resetEnterSave()
    if (canSave && target.hasAttribute('data-draft-key')) {
      // 结束名称编辑后，把下一次保存按键留在当前弹窗内。
      form.focus({ preventScroll: true })
      enterSaveArmed = document.activeElement === form
    } else {
      target.blur()
    }
    return
  }

  const shouldSave = enterSaveArmed && target === form && canSave
  resetEnterSave()
  if (target === form) event.preventDefault()
  if (shouldSave) void save()
}

function closeDialog() {
  if (busy.value) return
  emit('close')
}

function applyParsed(parsed: SpaceStructureDraft) {
  draft.value = mergeParsedDraft(draft.value, parsed)
}

let categoryRenameRefresh: Promise<void> | undefined

function refreshRenamedCategory(oldCode: string, newCode: string) {
  const before = loadedStructure.value
  const current = workspace.currentProject
  const floorId = workspace.currentFloorId
  if (!before || !current) return
  categoryRenameRefresh = (async () => {
    const latest = await workspace.loadSpaceStructure(current.projectId, true)
    if (!latest || current.projectId !== workspace.currentProjectId || loadedStructure.value !== before) return
    const rename = (space: SpaceStructure['floors'][number]['ungroupedSpaces'][number]) =>
      space.functionalZone === oldCode ? { ...space, functionalZone: newCode } : space
    const expectedFloors = before.floors.map(floor => ({
      ...floor,
      zones: floor.zones.map(zone => ({ ...zone, spaces: zone.spaces.map(rename) })),
      ungroupedSpaces: floor.ungroupedSpaces.map(rename),
    }))
    const changed = JSON.stringify(expectedFloors) !== JSON.stringify(before.floors)
    if ((latest.revision ?? 0) === (before.revision ?? 0) + Number(changed)
      && JSON.stringify(latest.floors) === JSON.stringify(expectedFloors)) {
      loadedStructure.value = latest
      initialStructureSignature.value = JSON.stringify(toSpaceStructurePayload(
        toDraftStructure(latest, current.floors), current.projectId, structureSaveOptions()))
    }
    if (floorId) await office.refreshCanvasAfterStructureRename(floorId)
  })()
}

function structureSaveOptions() {
  return { revision: loadedStructure.value?.revision ?? 0, original: loadedStructure.value }
}

async function save() {
  if (!canEdit.value || busy.value || loading.value) return
  error.value = ''
  const current = workspace.currentProject
  if (!current || (project && workspace.currentProjectId !== project.projectId)) {
    error.value = '请先选择项目'
    return
  }
  const trimmedName = projectName.value.trim()
  if (!trimmedName) {
    error.value = '请输入项目名称'
    return
  }
  if (!loadError.value) {
    const validation = validateDraftStructure(draft.value)
    if (validation) {
      error.value = validation
      return
    }
  }
  saving.value = true
  try {
    if (treeEditor.value) {
      const categoryOk = await treeEditor.value.flushCategoryEdits()
      if (!categoryOk) return
      await categoryRenameRefresh
    }
    const projectId = current.projectId
    await spacePlan.value?.saveChanges()
    if (trimmedName !== current.projectName) await workspace.updateProjectName(projectId, trimmedName)
    if (!loadError.value) {
      const payload = toSpaceStructurePayload(draft.value, projectId, structureSaveOptions())
      const signature = JSON.stringify(payload)
      if (signature !== initialStructureSignature.value) {
        const floorId = workspace.currentFloorId
        const flatten = (floor?: SpaceStructure['floors'][number]) => [
          ...(floor?.ungroupedSpaces ?? []), ...(floor?.zones.flatMap(zone => zone.spaces) ?? []),
        ]
        const previousSpaces = flatten(loadedStructure.value?.floors.find(floor => floor.floorId === floorId))
        const saved = await workspace.saveSpaceStructure(projectId, payload)
        loadedStructure.value = saved
        draft.value = toDraftStructure(saved, current.floors)
        initialStructureSignature.value = JSON.stringify(toSpaceStructurePayload(draft.value, projectId, structureSaveOptions()))
        const updatedFloor = saved.floors.find(floor => floor.floorId === floorId)
        const updatedSpaces = flatten(updatedFloor)
        const previousByName = new Map(previousSpaces.filter(space => space.canvasZoneId).map(space => [space.spaceId, { name: space.name, functionalZone: space.functionalZone || '' }]))
        const savedSpaceIds = new Set(updatedSpaces.map(space => space.spaceId))
        const removedBound = [...previousByName.keys()].some(spaceId => !savedSpaceIds.has(spaceId))
        if (removedBound || updatedSpaces.some(space => {
          const previous = previousByName.get(space.spaceId)
          return previous && (previous.name !== space.name || previous.functionalZone !== (space.functionalZone || ''))
        })) {
          await office.refreshCanvasAfterStructureRename(floorId)
        }
        await workspace.refreshProjects()
        const floors = workspace.currentProject?.floors ?? []
        if (floors.length && !floors.some(floor => floor.floorId === workspace.currentFloorId)) {
          await workspace.activateFloor(floors[0]!.floorId)
        }
      }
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
    <div class="space-dialog-backdrop" data-testid="space-structure-dialog-backdrop" @pointerdown.capture="resetEnterSave" @click.self="closeDialog">
      <form class="space-dialog" data-testid="space-structure-dialog" tabindex="-1" @blur.self="resetEnterSave" @submit.prevent="save" @keydown="onFormKeydown">
        <header class="dialog-head">
          <h2>{{ canEdit ? '编辑项目与楼层' : '查看项目与楼层' }}</h2>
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
          <SpaceStructureTreeEditor v-else ref="treeEditor" v-model:draft="draft" :can-edit="canEdit" :saving="saving" @category-renamed="refreshRenamedCategory" />
          <ProjectFloorPlanEditor v-if="project && canEdit" ref="spacePlan" :project-id="project.projectId"
            :floors="plannedFloors" :editable="canEdit" :saving="saving" />
        </div>

        <footer class="dialog-foot">
          <p v-if="error" class="alert foot-alert" role="alert">{{ error }}</p>
          <div class="foot-actions">
            <button type="button" class="cancel-btn" :disabled="busy" @click="closeDialog">关闭</button>
            <button type="submit" class="save-btn" :disabled="!canEdit || busy || loading">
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
.dialog-body > * { flex: none; }
.top-grid { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
.project-caption { margin: 0 0 10px; color: #8d8a8a; font-size: 20px; }
.field-label { display: grid; gap: 6px; font-size: 12px; font-weight: 600; color: #5f5765; }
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
