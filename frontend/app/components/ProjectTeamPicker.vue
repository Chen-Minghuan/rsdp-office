<script setup lang="ts">
import { useDealerTeams, type DealerTeam } from '~/composables/useDealerTeams'
import type { AssignableUser, ProjectTeam, ProjectTeamAssignment } from '~/types/workspace'

const props = defineProps<{
  savedTeams: ProjectTeam[]
  editing: boolean
  disabled: boolean
}>()

const emit = defineEmits<{
  change: [assignment: ProjectTeamAssignment | undefined, members: AssignableUser[]]
}>()

const api = useDealerTeams()
const originalIds = props.savedTeams.map(team => team.teamId)
const selectedIds = ref([...originalIds])
const teams = ref<DealerTeam[]>([])
const expanded = ref(false)
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const options = computed(() => teams.value.map(team => {
  const lead = team.members.find(member => member.userId === team.leaderUserId)
  return {
    ...team,
    leaderName: lead?.displayName || lead?.username || '未找到组长',
    active: team.members.filter(member => member.status === 'active'),
    saved: originalIds.includes(team.teamId),
  }
}))
const selected = computed(() => (loaded.value ? options.value : props.savedTeams)
  .filter(team => selectedIds.value.includes(team.teamId)))

function togglePanel() {
  expanded.value = !expanded.value
  if (expanded.value) void loadTeams()
}

async function loadTeams() {
  if (loading.value || loaded.value) return
  loading.value = true
  error.value = ''
  try {
    const list = await api.listTeams()
    if (originalIds.some(id => !list.some(team => team.teamId === id))) {
      error.value = '项目关联的小组已变更，请刷新项目后再调整。'
      return
    }
    teams.value = list
    loaded.value = true
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '小组加载失败'
  } finally {
    loading.value = false
  }
}

function toggle(teamId: string) {
  if (props.disabled) return
  selectedIds.value = selectedIds.value.includes(teamId)
    ? selectedIds.value.filter(id => id !== teamId) : [...selectedIds.value, teamId]
  // 只展开本次新增的关联。旧小组改人、取消关联、重新勾选均不改写已保存的项目名单。
  const added = options.value.filter(team => !team.saved && selectedIds.value.includes(team.teamId))
  const changed = added.length > 0 || selectedIds.value.length !== originalIds.length
  const members = new Map<string, AssignableUser>()
  for (const team of added) {
    for (const { userId, username, displayName } of team.active) {
      members.set(userId, { userId, username, displayName })
    }
  }
  emit('change', changed ? {
    teamIds: selectedIds.value,
    teamVersions: Object.fromEntries(added.map(team => [team.teamId, team.version])),
    expectedTeamIds: props.editing ? originalIds : undefined,
  } : undefined, [...members.values()])
}
</script>

<template>
  <section class="grid min-w-0 gap-2 rounded-xl border border-line bg-bg p-3" aria-label="项目小组">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-sm font-semibold">项目小组 <span class="ml-1 text-xs font-normal text-muted">可多选</span></h4>
      <button type="button" class="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-bronze-dark hover:bg-cream"
        :aria-expanded="expanded" :disabled="disabled" @click="togglePanel">
        {{ expanded ? '收起小组' : '按小组指派' }}<AppIcon name="chevronDown" size="3" :class="{ 'rotate-180': expanded }" />
      </button>
    </div>
    <div v-if="selected.length" class="flex flex-wrap gap-1.5" aria-label="已选小组">
      <span v-for="team in selected" :key="team.teamId" class="max-w-full break-all rounded-lg bg-accent-tint px-2 py-1 text-xs font-medium text-bronze-dark">{{ team.name }}</span>
    </div>
    <template v-if="expanded">
      <p v-if="loading" class="text-xs text-muted" role="status">正在读取小组…</p>
      <div v-else-if="error" class="text-xs text-red-700" role="alert">
        {{ error }} <button type="button" class="underline" @click="loadTeams">重试</button>
      </div>
      <p v-else-if="!options.length" class="text-xs text-muted">暂无小组。可在「小组管理」中创建，也可以直接按个人添加。</p>
      <div v-else class="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
        <label v-for="team in options" :key="team.teamId"
          class="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-sm"
          :class="selectedIds.includes(team.teamId) ? 'border-bronze bg-white' : 'border-line bg-white hover:bg-cream'">
          <input type="checkbox" class="shrink-0 accent-bronze" :aria-label="`指派小组 ${team.name}`"
            :checked="selectedIds.includes(team.teamId)" :disabled="disabled || (!team.saved && !team.active.length)"
            @change="toggle(team.teamId)">
          <span class="grid min-w-0 gap-1 break-all">
            <span class="font-semibold">{{ team.name }}</span>
            <span class="text-xs text-muted">组长 {{ team.leaderName }} · {{ team.active.length }} 人在用</span>
          </span>
        </label>
      </div>
    </template>
    <p v-if="expanded || selected.length" class="text-xs leading-5 text-muted">
      新选小组的在用成员将一并加入，项目负责人须单独指定。保存后，调整小组或取消关联不会改变项目名单。
    </p>
  </section>
</template>
