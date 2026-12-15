<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { canViewDealerTeams } from '~/composables/useDealerTeams'
import type { AssignableUser, ProjectTeam, ProjectTeamAssignment } from '~/types/workspace'

const props = withDefaults(defineProps<{
  leader: AssignableUser | null
  collaborators: AssignableUser[]
  projectId?: string
  existingMemberIds?: string[]
  savedTeams?: ProjectTeam[]
  canAdd?: boolean
  canRemove?: boolean
  leaderDisabled?: boolean
  /** 开发模式（未开启认证）允许不指定负责人。 */
  leaderOptional?: boolean
}>(), { canAdd: true, canRemove: true, leaderDisabled: false, leaderOptional: false })

const emit = defineEmits<{
  assignment: [ProjectTeamAssignment | undefined]
  'update:leader': [AssignableUser | null]
  'update:collaborators': [AssignableUser[]]
}>()

const api = useWorkspaceApi()
const { user } = useAuth()
const showTeams = computed(() => authEnabled && canViewDealerTeams(user.value))
const canAssignTeams = computed(() => showTeams.value && user.value?.role === 'DEALER')
const newTeamMembers = ref<AssignableUser[]>([])
const groupUserIds = computed(() => new Set(newTeamMembers.value.map(member => member.userId)))
const initialLeader = props.leader
let leaderChosen = false
let automaticIds = new Set<string>()
const candidates = ref<AssignableUser[]>([])
const keyword = ref('')
const searching = ref(false)
const loadError = ref('')

const leaderOptions = computed(() => {
  // 搜索结果有数量上限，小组带入的人仍应可指定为负责人。
  const options = new Map<string, AssignableUser>()
  for (const candidate of [...candidates.value, ...newTeamMembers.value, props.leader]) {
    if (candidate && !candidate.factorySales) options.set(candidate.userId, candidate)
  }
  return [...options.values()]
})

const collaboratorOptions = computed(() => candidates.value.filter(user =>
  user.userId !== props.leader?.userId && !props.collaborators.some(item => item.userId === user.userId)))

watch([() => props.projectId, () => props.canAdd, keyword], ([projectId, canAdd, value], previous, onCleanup) => {
  candidates.value = []
  loadError.value = ''
  if (!canAdd) return
  searching.value = true
  let stale = false
  const timer = setTimeout(async () => {
    try {
      const users = await api.listAssignableUsers(value.trim() || undefined, projectId)
      if (!stale) candidates.value = users
    } catch (cause) {
      if (!stale) loadError.value = cause instanceof Error ? cause.message : '用户查询失败'
    } finally {
      if (!stale) searching.value = false
    }
  }, previous.length && previous[2] !== value ? 300 : 0)
  onCleanup(() => {
    stale = true
    clearTimeout(timer)
  })
}, { immediate: true })

// 自动带入的成员与手工添加的人分开记录，取消一个小组时只撤掉该组独有的新增人。
function refreshCollaborators(leader: AssignableUser | null) {
  const members = new Map(props.collaborators.filter(member => !automaticIds.has(member.userId))
    .map(member => [member.userId, member]))
  automaticIds = new Set<string>()
  for (const member of newTeamMembers.value) {
    if (!members.has(member.userId)) {
      members.set(member.userId, member)
      automaticIds.add(member.userId)
    }
  }
  if (leader) members.delete(leader.userId)
  emit('update:collaborators', [...members.values()])
}

function assignTeams(assignment: ProjectTeamAssignment | undefined, members: AssignableUser[]) {
  if (!canAssignTeams.value || !props.canAdd || props.leaderDisabled) return
  newTeamMembers.value = members
  let leader = props.leader
  if (!props.projectId && !leaderChosen) {
    leader = members.length ? null : initialLeader
    emit('update:leader', leader)
  }
  refreshCollaborators(leader)
  emit('assignment', assignment)
}

function selectLeader(event: Event) {
  if (props.leaderDisabled) return
  const userId = (event.target as HTMLSelectElement).value
  const user = leaderOptions.value.find(item => item.userId === userId) || null
  leaderChosen = true
  emit('update:leader', user)
  refreshCollaborators(user)
}

function addCollaborator(user: AssignableUser) {
  if (!props.canAdd) return
  emit('update:collaborators', [...props.collaborators, user])
}

function canUndoOrRemove(userId: string) {
  return !groupUserIds.value.has(userId) && (props.canRemove || (props.canAdd && !props.existingMemberIds?.includes(userId)))
}

function removeCollaborator(userId: string) {
  if (!canUndoOrRemove(userId)) return
  emit('update:collaborators', props.collaborators.filter(item => item.userId !== userId))
}

function userLabel(user: AssignableUser) {
  return user.displayName && user.displayName !== user.username ? `${user.displayName}（${user.username}）` : user.username
}

</script>

<template>
  <section class="grid min-w-0 gap-3" data-testid="project-member-editor">
    <div>
      <h3 class="text-sm font-semibold">项目成员</h3>
      <p class="mt-1 text-xs leading-5 text-muted">项目负责人和项目协作者都能添加成员。仅主号和负责人可移出成员，厂家业务员只能查看项目。</p>
    </div>
    <ProjectTeamPicker v-if="canAssignTeams" :saved-teams="savedTeams ?? []" :editing="!!projectId"
      :disabled="leaderDisabled || !canAdd" @change="assignTeams" />
    <div v-else-if="showTeams && savedTeams?.length" class="flex flex-wrap items-center gap-2 text-xs" aria-label="项目小组">
      <span class="text-muted">项目小组</span>
      <span v-for="team in savedTeams" :key="team.teamId" class="max-w-full break-all rounded-lg bg-cream px-2 py-1">{{ team.name }}</span>
    </div>
    <label class="grid min-w-0 gap-2 text-sm font-semibold">项目负责人
      <select :value="leader?.userId || ''" :disabled="leaderDisabled" data-testid="leader-select"
        class="w-full min-w-0 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal outline-none focus:border-bronze disabled:opacity-60"
        @change="selectLeader">
        <option v-if="leaderOptional" value="">（暂不指定）</option>
        <option v-else disabled value="">请选择项目负责人</option>
        <option v-for="user in leaderOptions" :key="user.userId" :value="user.userId">{{ userLabel(user) }}</option>
      </select>
    </label>
    <slot name="after-leader" />
    <div class="grid min-w-0 gap-2">
      <span class="text-sm font-semibold">项目协作者与厂家业务员</span>
      <p v-if="newTeamMembers.length" class="text-xs leading-5 text-muted" aria-live="polite">小组成员已去重，可继续跨组添加个人。随组加入的成员可在保存后单独移出。</p>
      <div v-if="collaborators.length" class="flex flex-wrap gap-2">
        <span v-for="user in collaborators" :key="user.userId" data-testid="collaborator-tag"
          class="inline-flex max-w-full flex-wrap items-center gap-1 break-all rounded-lg border border-line bg-white py-1.5 pl-3 pr-1.5 text-xs font-semibold">
          {{ userLabel(user) }}
          <span v-if="user.factorySales" class="text-xs font-normal text-muted">厂家业务员 · 仅查看</span>
          <span v-if="groupUserIds.has(user.userId)" class="text-xs font-normal text-bronze-dark">随组加入</span>
          <button v-if="canUndoOrRemove(user.userId)" type="button" class="rounded p-1 text-muted hover:bg-cream hover:text-ink"
            :aria-label="`${existingMemberIds?.includes(user.userId) ? '移出成员' : '取消添加'} ${userLabel(user)}`" @click="removeCollaborator(user.userId)"><AppIcon name="close" size="3" /></button>
        </span>
      </div>
      <template v-if="canAdd">
        <input v-model="keyword" class="rounded-xl border border-line px-4 py-2.5 text-sm outline-none focus:border-bronze"
          placeholder="按账号或用户名搜索成员" data-testid="collaborator-search" @keydown.enter.prevent>
        <div v-if="collaboratorOptions.length" class="grid gap-1 rounded-xl border border-line bg-bg p-2">
          <button v-for="user in collaboratorOptions" :key="user.userId" type="button" data-testid="collaborator-option"
            class="flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-white"
            @click="addCollaborator(user)">
            <span>{{ userLabel(user) }}<span v-if="user.factorySales" class="ml-2 text-xs text-muted">厂家业务员 · 仅查看</span></span><AppIcon name="plus" size="4" class="text-muted" />
          </button>
        </div>
        <p v-else-if="!searching" class="text-xs text-muted">暂无可添加的用户</p>
      </template>
      <p v-if="loadError" role="alert" class="text-xs text-red-700">{{ loadError }}</p>
    </div>
  </section>
</template>
