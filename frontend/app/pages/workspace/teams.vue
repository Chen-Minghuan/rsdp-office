<script setup lang="ts">
import { UserGroupIcon } from '@heroicons/vue/24/outline'
import { canViewDealerTeams, useDealerTeams, type DealerTeam, type DealerTeamMember } from '~/composables/useDealerTeams'

const { user } = useAuth()
const api = useDealerTeams()
const office = useOfficeApi()
const authorized = computed(() => canViewDealerTeams(user.value))
const canManage = computed(() => authorized.value && user.value?.role === 'DEALER')
const teams = ref<DealerTeam[]>([])
const staff = ref<DealerTeamMember[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const notice = ref('')
const search = ref('')
const ledOnly = ref(false)
const ledCount = computed(() => teams.value.filter(team => team.leaderUserId === user.value?.userId).length)
const visibleTeams = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  return teams.value.filter(team => (!ledOnly.value || team.leaderUserId === user.value?.userId)
    && (!keyword || team.name.toLowerCase().includes(keyword) || team.members.some(member => matches(member, keyword))))
})

const dialog = ref<HTMLDialogElement | null>(null)
const target = ref<DealerTeam | null>(null)
const dissolving = ref(false)
const teamName = ref('')
const leaderId = ref('')
const memberIds = ref<string[]>([])
const keyword = ref('')
const formError = ref('')
const canReload = ref(false)
const candidates = computed(() => staff.value.filter(member => matches(member, keyword.value.trim().toLowerCase())))
const selectedLeader = computed(() => staff.value.find(member => member.userId === leaderId.value))
const unavailable = computed(() => target.value?.members.filter(member => memberIds.value.includes(member.userId)
  && !staff.value.some(available => available.userId === member.userId)) ?? [])
let generation = 0

function matches(member: DealerTeamMember, query: string) {
  return member.displayName.toLowerCase().includes(query) || member.username.toLowerCase().includes(query)
}

function showName(member: DealerTeamMember) {
  return member.displayName || member.username
}

async function load() {
  const current = ++generation
  dialog.value?.close()
  teams.value = []
  staff.value = []
  search.value = ''
  ledOnly.value = false
  notice.value = ''
  error.value = ''
  saving.value = false
  loading.value = authorized.value
  if (!authorized.value) return
  try {
    const [groups, users] = await Promise.all([api.listTeams(), canManage.value ? office.listWorkspaceUsers() : []])
    if (current !== generation) return
    teams.value = groups
    staff.value = users.filter(account => account.role === 'USER' && account.status === 'active'
      && account.source !== 'FACTORY_SALES')
  } catch (cause) {
    if (current === generation) error.value = cause instanceof Error ? cause.message : '小组加载失败'
  } finally {
    if (current === generation) loading.value = false
  }
}

watch([() => user.value?.userId, authorized, canManage], load, { immediate: true })
onBeforeUnmount(() => { generation++ })

function openDialog(team: DealerTeam | null, remove = false) {
  if (!canManage.value || loading.value || saving.value) return
  target.value = team
  dissolving.value = remove
  teamName.value = team?.name ?? ''
  memberIds.value = team?.members.map(member => member.userId) ?? []
  leaderId.value = team?.leaderUserId ?? ''
  keyword.value = ''
  formError.value = ''
  notice.value = ''
  canReload.value = false
  nextTick(() => dialog.value?.showModal())
}

function selectLeader(id: string) {
  if (!memberIds.value.includes(id)) memberIds.value.push(id)
  leaderId.value = id
}

function removeMember(id: string) {
  memberIds.value = memberIds.value.filter(value => value !== id)
  if (leaderId.value === id) leaderId.value = ''
}

async function save() {
  if (!canManage.value || saving.value) return
  const current = generation
  const team = target.value
  const name = teamName.value.trim()
  formError.value = ''
  canReload.value = false
  if (!dissolving.value) {
    if (!name) { formError.value = '请输入小组名称'; return }
    if (unavailable.value.length) { formError.value = '请先移出已停用或不可用的组员'; return }
    if (!leaderId.value || !memberIds.value.includes(leaderId.value)) { formError.value = '请指定一名小组组长'; return }
  }
  saving.value = true
  try {
    if (dissolving.value && team) {
      await api.deleteTeam(team.teamId, team.version)
      if (current !== generation) return
      teams.value = teams.value.filter(item => item.teamId !== team.teamId)
      notice.value = `已解散「${team.name}」，原有项目成员和负责人保持不变。`
    } else {
      const input = { name, leaderUserId: leaderId.value, memberUserIds: [...memberIds.value] }
      const result = team
        ? await api.updateTeam(team.teamId, { ...input, version: team.version })
        : await api.createTeam(input)
      if (current !== generation) return
      teams.value = team ? teams.value.map(item => item.teamId === team.teamId ? result : item) : [result, ...teams.value]
      search.value = ''
      notice.value = team ? `已更新「${result.name}」，原有项目保持不变。` : `已创建「${result.name}」。`
    }
    dialog.value?.close()
  } catch (cause) {
    if (current !== generation) return
    formError.value = cause instanceof Error ? cause.message : '操作失败，请稍后重试'
    canReload.value = cause instanceof Error && 'code' in cause && (cause.code === 409 || cause.code === 404)
  } finally {
    if (current === generation) saving.value = false
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-5xl p-4 sm:p-6 lg:p-8">
    <p v-if="!authorized" class="border border-line p-6 text-sm text-muted">请使用经销商主号或经销商员工账号查看小组。</p>
    <template v-else>
      <header class="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="text-xl font-semibold">{{ canManage ? '小组管理' : '我的小组' }}</h1>
          <p class="mt-1 text-sm leading-6 text-muted">小组组长和项目负责人分别指定。调整小组不会改变已有项目的成员或权限。</p>
        </div>
        <button v-if="canManage" type="button" class="flex items-center gap-1.5 bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-ink disabled:opacity-50"
          :disabled="loading || !!error || !staff.length" @click="openDialog(null)">
          <AppIcon name="plus" size="4" />新建小组
        </button>
      </header>

      <p v-if="loading" class="py-8 text-center text-sm text-muted">正在加载小组…</p>
      <p v-else-if="error" role="alert" class="flex flex-wrap items-center gap-3 border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {{ error }}<button type="button" class="underline" @click="load">重新加载</button>
      </p>
      <template v-else>
        <p v-if="notice" role="status" class="mb-4 text-sm text-green">{{ notice }}</p>
        <p v-if="canManage && !staff.length" class="mb-4 bg-bg px-4 py-3 text-sm text-muted">
          新建小组需要在用的经销商员工。<NuxtLink to="/workspace/users" class="font-medium text-accent-ink underline">前往工作区账号开户</NuxtLink>
        </p>
        <div v-if="teams.length" class="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div v-if="!canManage" class="flex items-center gap-1 text-sm">
            <button v-for="filter in [{ led: false, label: '全部小组', count: teams.length }, { led: true, label: '我带领的', count: ledCount }]"
              :key="filter.label" type="button" :aria-pressed="ledOnly === filter.led" class="px-3 py-2"
              :class="ledOnly === filter.led ? 'bg-accent-tint font-semibold text-accent-ink' : 'text-muted hover:bg-bg'"
              @click="ledOnly = filter.led">{{ filter.label }} · {{ filter.count }}</button>
          </div>
          <p v-else class="text-sm text-muted">共 <strong class="font-semibold text-ink">{{ teams.length }}</strong> 个小组 · 员工可以加入多个小组</p>
          <input v-model="search" type="search" aria-label="搜索小组或成员" placeholder="搜索小组、姓名或账号"
            class="min-w-0 w-full border border-line px-3 py-2 text-sm sm:w-64">
        </div>
        <div v-if="!visibleTeams.length" class="grid justify-items-center gap-3 border border-dashed border-line px-4 py-14 text-center text-sm text-muted">
          <UserGroupIcon class="size-9 text-accent" aria-hidden="true" />
          <template v-if="!teams.length">
            <p>{{ canManage ? '还没有小组' : '你还没有加入小组' }}</p>
            <p v-if="canManage && staff.length">点击「新建小组」，选择组员并指定组长。</p>
          </template>
          <p v-else>{{ search ? '没有匹配的小组或成员' : '你还没有担任小组组长' }}</p>
        </div>
        <div v-else class="grid items-start gap-4 lg:grid-cols-2">
          <article v-for="team in visibleTeams" :key="team.teamId" :aria-label="team.name" class="min-w-0 border border-line bg-white">
            <header class="flex flex-wrap items-center gap-2 border-b border-line bg-bg px-4 py-3">
              <h2 class="min-w-0 break-all text-base font-semibold">{{ team.name }}</h2>
              <span class="text-xs text-muted">{{ team.members.length }} 人</span>
              <div v-if="canManage" class="ml-auto flex items-center gap-2 text-xs">
                <button type="button" class="px-1.5 py-1 font-medium text-accent-ink hover:bg-accent-tint" @click="openDialog(team)">编辑小组</button>
                <button type="button" class="px-1.5 py-1 text-muted hover:text-red-700" @click="openDialog(team, true)">解散</button>
              </div>
              <span v-else-if="team.leaderUserId === user?.userId" class="ml-auto text-xs font-medium text-accent-ink">我带领的</span>
            </header>
            <ul class="divide-y divide-line px-4">
              <li v-for="member in team.members" :key="member.userId" class="flex flex-wrap items-center gap-2 py-3 text-sm">
                <span class="break-all font-medium">{{ showName(member) }}</span>
                <span v-if="member.userId === user?.userId" class="text-xs text-muted">（我）</span>
                <span class="break-all text-xs text-muted">{{ member.username }}</span>
                <span v-if="member.status !== 'active'" class="text-xs text-red-700">已停用</span>
                <span v-if="member.userId === team.leaderUserId" class="ml-auto bg-accent-tint px-2 py-1 text-xs font-medium text-accent-ink">组长</span>
              </li>
            </ul>
          </article>
        </div>
      </template>
    </template>

    <dialog v-if="canManage" ref="dialog" aria-labelledby="team-title" class="m-auto max-h-[90dvh] w-[min(92vw,34rem)] overflow-y-auto border border-line bg-white text-ink backdrop:bg-black/35"
      @cancel="saving && $event.preventDefault()">
      <form class="grid gap-4 p-5 sm:p-6" @submit.prevent="save">
        <h2 id="team-title" class="text-lg font-semibold">{{ dissolving ? '解散小组' : target ? '编辑小组' : '新建小组' }}</h2>
        <p v-if="dissolving" class="break-all text-sm leading-6">确认解散「{{ target?.name }}」？组员账号会保留，已有项目的成员、负责人和权限不变。</p>
        <fieldset v-else class="grid min-w-0 gap-3" :disabled="saving">
          <label class="grid gap-2 text-sm font-medium">小组名称
            <input v-model="teamName" class="min-w-0 border border-line px-3 py-2 font-normal" maxlength="100" placeholder="例如，空间设计一组" autofocus>
          </label>
          <p class="text-sm font-medium">组员（{{ memberIds.length }}） · 组长{{ selectedLeader ? ' ' + showName(selectedLeader) : '待指定' }}</p>
          <p class="text-xs leading-5 text-muted">可选择多名员工。指定组长会同时将其加入本组，项目负责人仍需在项目中单独指定。</p>
          <div v-for="member in unavailable" :key="member.userId" class="flex items-center justify-between gap-2 bg-red-50 px-3 py-2 text-xs text-red-800">
            <span class="break-all">{{ showName(member) }} 已停用或不可用</span>
            <button type="button" class="shrink-0 underline" @click="removeMember(member.userId)">移出小组</button>
          </div>
          <input v-model="keyword" type="search" class="min-w-0 border border-line px-3 py-2 text-sm" aria-label="搜索经销商员工" placeholder="搜索员工姓名或账号">
          <ul class="max-h-[32dvh] divide-y divide-line overflow-y-auto border border-line">
            <li v-if="!candidates.length" class="p-4 text-center text-sm text-muted">没有匹配的在用员工</li>
            <li v-for="member in candidates" :key="member.userId" class="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-bg">
              <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                <input type="checkbox" class="size-4 shrink-0 accent-accent" :aria-label="`选择${showName(member)}为组员`"
                  :checked="memberIds.includes(member.userId)" @change="memberIds.includes(member.userId) ? removeMember(member.userId) : memberIds.push(member.userId)">
                <span class="min-w-0 break-all">{{ showName(member) }} <small class="text-xs text-muted">{{ member.username }}</small></span>
              </label>
              <label class="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs" :class="leaderId === member.userId ? 'font-semibold text-accent-ink' : 'text-muted'">
                <input type="radio" name="team-leader" class="size-4 accent-accent" :checked="leaderId === member.userId"
                  :aria-label="`指定${showName(member)}为组长`" @change="selectLeader(member.userId)">组长
              </label>
            </li>
          </ul>
        </fieldset>
        <p v-if="formError" role="alert" class="text-sm text-red-700">{{ formError }}</p>
        <footer class="flex flex-wrap justify-end gap-2">
          <button type="button" class="border border-line px-4 py-2 text-sm" :disabled="saving" @click="dialog?.close()">取消</button>
          <button v-if="canReload" type="button" class="border border-line px-4 py-2 text-sm" :disabled="saving" @click="load">重新加载</button>
          <button type="submit" class="px-4 py-2 text-sm font-medium text-white disabled:opacity-50" :class="dissolving ? 'bg-red-700' : 'bg-accent hover:bg-accent-ink'"
            :disabled="saving">{{ saving ? '处理中…' : dissolving ? '确认解散' : target ? '保存修改' : '创建小组' }}</button>
        </footer>
      </form>
    </dialog>
  </div>
</template>
