<script setup lang="ts">
import { authEnabled, useAuth } from '~/composables/useAuth'
import type { AssignableUser, ProjectPermission, ProjectTeamAssignment, SpaceStructure, SpaceStructureDraft } from '~/types/workspace'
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
const { user } = useAuth()
const project = workspace.currentProject
const assignment = ref<ProjectTeamAssignment>()
const projectName = ref(project?.projectName || '')
const draft = ref<DraftStructure>(toDraftStructure(
  workspace.spaceStructureProjectId === project?.projectId ? workspace.spaceStructure : null,
  project?.floors ?? [],
))
const leader = ref<AssignableUser | null>(project?.leader ? { ...project.leader } : null)
const collaborators = ref<AssignableUser[]>(project?.collaborators.map(member => ({ ...member })) || [])
const access = computed(() => projectSettingsAccess(workspace.currentProject, user.value))
const canAdd = computed(() => !authEnabled || access.value.canAdd)
const canRemove = computed(() => !authEnabled || access.value.canRemove)
const canGrant = computed(() => authEnabled && access.value.canGrant)
const canEdit = computed(() => !authEnabled || access.value.canEdit)
const canSave = computed(() => canEdit.value || canAdd.value || canRemove.value || canGrant.value)
const grantableMembers = computed(() => [
  ...(leader.value ? [{ ...leader.value, title: '项目负责人' }] : []),
  ...collaborators.value.filter(member => !member.factorySales).map(member => ({ ...member, title: '项目协作者' })),
])
const permissionChoices: { key: ProjectPermission; label: string }[] = [
  { key: 'READ', label: '项目查看' },
  { key: 'EDIT', label: '项目编辑' },
  { key: 'QUOTE_READ', label: '报价查看' },
  { key: 'MARGIN_READ', label: '毛利查看' },
  { key: 'EXPORT_PROJECT', label: '方案导出' },
  { key: 'EXPORT_QUOTE', label: '报价导出' },
]
const originalLeaderId = project?.leader?.userId
const ownerTakingOver = computed(() => canGrant.value && user.value?.role === 'DEALER'
  && user.value.workspaceType === 'DEALER' && leader.value?.userId === user.value.userId
  && originalLeaderId !== user.value.userId)
const originalMembers = [...(project?.leader ? [project.leader] : []), ...(project?.collaborators ?? [])]
const expectedMemberIds = originalMembers.map(member => member.userId)
const originalGrants = Object.fromEntries(originalMembers.map(member => [
  member.userId, permissionChoices.map(choice => choice.key).filter(key =>
    member.permissions?.includes(key) && (key !== 'MARGIN_READ' || member.userId === originalLeaderId)),
]))
const grants = reactive<Record<string, ProjectPermission[]>>({ ...originalGrants })

const loading = ref(false)
const loadError = ref('')
const initialStructureSignature = ref('')
const saving = ref(false)
const uploadBusy = ref(false)
const error = ref('')
const busy = computed(() => saving.value || uploadBusy.value)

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
    draft.value = toDraftStructure(structure, current.floors)
    initialStructureSignature.value = JSON.stringify(toSpaceStructurePayload(draft.value, current.projectId))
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

function permissionsFor(userId: string): ProjectPermission[] {
  const flags = grants[userId] ?? ['READ']
  if (userId !== leader.value?.userId) return flags.filter(flag => flag !== 'MARGIN_READ')
  return flags.includes('READ') ? flags : ['READ', ...flags]
}

function togglePermission(userId: string, permission: ProjectPermission, checked: boolean) {
  if (userId === leader.value?.userId && permission === 'READ' && !checked) return
  if (userId !== leader.value?.userId && permission === 'MARGIN_READ') return
  const flags = new Set(permissionsFor(userId))
  if (checked) {
    flags.add('READ')
    flags.add(permission)
    if (permission === 'MARGIN_READ' || permission === 'EXPORT_QUOTE') flags.add('QUOTE_READ')
  } else if (permission === 'READ') {
    flags.clear()
  } else {
    flags.delete(permission)
    if (permission === 'QUOTE_READ') {
      flags.delete('MARGIN_READ')
      flags.delete('EXPORT_QUOTE')
    }
  }
  grants[userId] = [...flags]
}

async function save() {
  if (!canSave.value || busy.value || loading.value) return
  error.value = ''
  const current = workspace.currentProject
  if (!current || (project && workspace.currentProjectId !== project.projectId)) {
    error.value = '请先选择项目'
    return
  }
  const trimmedName = projectName.value.trim()
  if (canEdit.value) {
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
  }
  saving.value = true
  try {
    const projectId = current.projectId
    if (canEdit.value) {
      if (trimmedName !== current.projectName) await workspace.updateProjectName(projectId, trimmedName)
      if (!loadError.value) {
        const payload = toSpaceStructurePayload(draft.value, projectId)
        const signature = JSON.stringify(payload)
        if (signature !== initialStructureSignature.value) {
          await workspace.saveSpaceStructure(projectId, payload)
          initialStructureSignature.value = signature
          await workspace.refreshProjects()
          const floors = workspace.currentProject?.floors ?? []
          if (floors.length && !floors.some(floor => floor.floorId === workspace.currentFloorId)) {
            await workspace.activateFloor(floors[0]!.floorId)
          }
        }
      }
    }
    if (leader.value && (canAdd.value || canRemove.value || canGrant.value)) {
      const collaboratorUserIds = collaborators.value.map(member => member.userId)
      const membersChanged = leader.value.userId !== originalLeaderId
        || collaboratorUserIds.length + 1 !== expectedMemberIds.length
        || collaboratorUserIds.some(id => !expectedMemberIds.includes(id))
      const grantsChanged = canGrant.value && grantableMembers.value.some(member => {
        const before = originalGrants[member.userId] ?? []
        const after = permissionsFor(member.userId)
        return before.length !== after.length || before.some(permission => !after.includes(permission))
      })
      if (membersChanged || grantsChanged || (canGrant.value && assignment.value)) {
        const updated = await workspace.updateMembers(projectId, {
          ...(canGrant.value ? assignment.value : undefined),
          leaderUserId: leader.value.userId, collaboratorUserIds, expectedMemberIds,
          permissions: canGrant.value ? Object.fromEntries(grantableMembers.value.map(member =>
            [member.userId, permissionsFor(member.userId)])) : undefined,
        })
        if (updated && ownerTakingOver.value) window.dispatchEvent(new Event('office:pricing-changed'))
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
    <div class="space-dialog-backdrop" data-testid="space-structure-dialog-backdrop" @click.self="closeDialog">
      <form class="space-dialog" data-testid="space-structure-dialog" @submit.prevent="save">
        <header class="dialog-head">
          <h2>{{ canEdit ? '编辑项目与楼层' : '管理项目成员' }}</h2>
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

          <section class="members-section" aria-label="项目成员与权限">
            <h3 class="members-title">项目成员与权限</h3>
            <ProjectMemberEditor v-model:leader="leader" v-model:collaborators="collaborators"
              :saved-teams="project?.teams" @assignment="assignment = $event"
              :project-id="project?.projectId" :existing-member-ids="expectedMemberIds" :can-add="canAdd && !saving" :can-remove="canRemove && !saving"
              :leader-optional="!authEnabled" :leader-disabled="saving || (authEnabled && !canGrant)" />
            <p v-if="ownerTakingOver" role="status" class="taking-over">
              主号接手后，项目将清除单独设置并跟随经销区计价。已确认报价不变。
            </p>
            <section v-if="canGrant && grantableMembers.length" class="permission-table-wrap">
              <table class="permission-table" aria-label="项目成员权限">
                <thead>
                  <tr>
                    <th scope="col">成员</th>
                    <th v-for="permission in permissionChoices" :key="permission.key" scope="col">{{ permission.label }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="member in grantableMembers" :key="member.userId">
                    <th scope="row">{{ member.displayName || member.username }} · {{ member.title }}</th>
                    <td v-for="permission in permissionChoices" :key="permission.key">
                      <span v-if="permission.key === 'MARGIN_READ' && member.userId !== leader?.userId" class="muted" title="仅可为项目负责人开启毛利查看">—</span>
                      <input v-else type="checkbox" :checked="permissionsFor(member.userId).includes(permission.key)"
                        :disabled="saving || (member.userId === leader?.userId && permission.key === 'READ')"
                        :aria-label="`${member.displayName || member.username}的${permission.label}`"
                        @change="togglePermission(member.userId, permission.key, ($event.target as HTMLInputElement).checked)">
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </section>
        </div>

        <footer class="dialog-foot">
          <p v-if="error" class="alert foot-alert" role="alert">{{ error }}</p>
          <div class="foot-actions">
            <button type="button" class="cancel-btn" :disabled="busy" @click="closeDialog">关闭</button>
            <button type="submit" class="save-btn" :disabled="!canSave || busy || loading">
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
.field-hint { margin: 8px 0 0; font-size: 11px; line-height: 1.6; color: #8d8a8a; }
.name-input { min-width: 0; padding: 8px 10px; border: 1px solid #e4e0e2; border-radius: 6px; background: #fff; font: inherit; font-size: 13px; color: #2f2a2f; outline: none; }
.name-input:focus { border-color: #9a5ac2; }
.tree-hint { margin: 0; padding: 16px 4px; color: #8d8a8a; font-size: 12px; }
.alert { margin: 0; padding: 8px 10px; border: 1px solid #f3c4bd; border-radius: 6px; background: #fdf2f0; color: #a13427; font-size: 12px; }
.retry-btn { border: 0; background: transparent; color: #6b3d92; font: inherit; cursor: pointer; }
.members-section { display: grid; gap: 10px; padding-top: 12px; border-top: 1px solid #ece8ec; }
.members-title { margin: 0; font-size: 13px; font-weight: 700; color: #3a3340; }
.taking-over { margin: 0; font-size: 12px; color: #92400e; }
.permission-table-wrap { overflow-x: auto; border: 1px solid #e4e0e2; border-radius: 6px; }
.permission-table { width: 100%; border-collapse: collapse; white-space: nowrap; text-align: left; font-size: 12px; }
.permission-table th, .permission-table td { padding: 6px 8px; }
.permission-table thead { background: #f5f1f7; color: #6f6c6c; }
.permission-table td { text-align: center; }
.permission-table tbody tr { border-top: 1px solid #ece8ec; }
.permission-table .muted { color: #8d8a8a; }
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
