<script setup lang="ts">
import { authEnabled, useAuth } from '~/composables/useAuth'
import type { AssignableUser, ProjectPermission, ProjectTeamAssignment } from '~/types/workspace'
import { projectSettingsAccess } from '~/utils/projectPermissions'

const emit = defineEmits<{ close: [] }>()
const workspace = useWorkspaceStore()
const { user, sessionChangePending, sessionGeneration } = useAuth()
const project = workspace.currentProject
const assignment = ref<ProjectTeamAssignment>()
const leader = ref<AssignableUser | null>(project?.leader ? { ...project.leader } : null)
const collaborators = ref<AssignableUser[]>(project?.collaborators.map(user => ({ ...user })) || [])
const access = computed(() => projectSettingsAccess(workspace.currentProject, user.value))
const canAdd = computed(() => !authEnabled || access.value.canAdd)
const canRemove = computed(() => !authEnabled || access.value.canRemove)
const canGrant = computed(() => authEnabled && access.value.canGrant)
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
const saving = ref(false)
const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())
const error = ref('')
const canManage = computed(() => !sessionChangePending.value && (canAdd.value || canRemove.value || canGrant.value))

watch([() => workspace.currentProjectId, sessionGeneration], () => emit('close'))

function closeDialog() {
  if (!saving.value) emit('close')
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
  if (saving.value || !canManage.value || !project || workspace.currentProjectId !== project.projectId) return
  error.value = ''
  if (!leader.value) { error.value = '项目负责人不能为空'; return }
  saving.value = true
  try {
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
      const updated = await workspace.updateMembers(project.projectId, {
        ...(canGrant.value ? assignment.value : undefined),
        leaderUserId: leader.value.userId, collaboratorUserIds, expectedMemberIds,
        permissions: canGrant.value ? Object.fromEntries(grantableMembers.value.map(member =>
          [member.userId, permissionsFor(member.userId)])) : undefined,
      })
      if (updated && ownerTakingOver.value) window.dispatchEvent(new Event('office:pricing-changed'))
    }
    emit('close')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '项目成员保存失败'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="m-auto w-[min(48rem,calc(100%_-_2rem))] rounded-2xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/30"
      aria-labelledby="project-members-title" @click.self="closeDialog" @cancel.prevent="closeDialog">
      <form class="p-6" @submit.prevent="save">
        <div class="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="project-members-title" class="text-lg font-bold">管理项目成员</h2>
            <p class="mt-1 text-xs text-muted">{{ project?.projectName }}</p>
          </div>
          <button type="button" class="rounded-lg p-2 text-muted hover:bg-cream" aria-label="关闭成员管理"
            :disabled="saving" @click="closeDialog"><AppIcon name="close" /></button>
        </div>
        <div class="grid max-h-[65vh] gap-5 overflow-y-auto pr-1">
          <ProjectMemberEditor v-model:leader="leader" v-model:collaborators="collaborators"
            :saved-teams="project?.teams" @assignment="assignment = $event"
            :project-id="project?.projectId" :existing-member-ids="expectedMemberIds" :can-add="canAdd && canManage && !saving" :can-remove="canRemove && canManage && !saving"
            :leader-optional="!authEnabled" :leader-disabled="saving || !canGrant || !canManage" />
          <p v-if="ownerTakingOver" role="status" class="text-xs text-amber-800">
            主号接手后，项目将清除单独设置并跟随经销区计价。已确认报价不变。
          </p>
          <section v-if="canGrant && grantableMembers.length" class="overflow-x-auto rounded-xl border border-line">
            <table class="w-full whitespace-nowrap text-left text-xs" aria-label="项目成员权限">
              <thead class="bg-cream text-muted"><tr>
                <th scope="col" class="p-2">成员</th>
                <th v-for="permission in permissionChoices" :key="permission.key" scope="col" class="p-2 text-center">{{ permission.label }}</th>
              </tr></thead>
              <tbody>
                <tr v-for="member in grantableMembers" :key="member.userId" class="border-t border-line">
                  <th scope="row" class="p-2">{{ member.displayName || member.username }} · {{ member.title }}</th>
                  <td v-for="permission in permissionChoices" :key="permission.key" class="p-2 text-center">
                    <span v-if="permission.key === 'MARGIN_READ' && member.userId !== leader?.userId" class="text-muted" title="仅可为项目负责人开启毛利查看">—</span>
                    <input v-else type="checkbox" :checked="permissionsFor(member.userId).includes(permission.key)"
                      :disabled="saving || !canManage || (member.userId === leader?.userId && permission.key === 'READ')"
                      :aria-label="`${member.displayName || member.username}的${permission.label}`"
                      @change="togglePermission(member.userId, permission.key, ($event.target as HTMLInputElement).checked)">
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
        </div>
        <p v-if="error" role="alert" class="mt-4 text-xs text-red-700">{{ error }}</p>
        <div class="mt-5 flex justify-end gap-3">
          <button type="button" class="rounded-xl border border-line px-4 py-2 text-sm" :disabled="saving" @click="closeDialog">关闭</button>
          <button v-if="canManage" type="submit" class="rounded-xl bg-bronze px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" :disabled="saving">{{ saving ? '保存中…' : '保存修改' }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>
