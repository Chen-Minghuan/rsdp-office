<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { useDealerOversight } from '~/composables/useDealerOversight'
import { projectStatusOptions, type ProjectStatusFilter } from '~/utils/projectStatus'

const { user } = useAuth()
const route = useRoute()
const authorized = computed(() => authEnabled && user.value?.role === 'ADMIN')
const { workspaceId, projectId, list, area, project } = useDealerOversight()
const { data: dealers, loading, error } = list
const { data: detail, loading: areaLoading, error: areaError } = area
const { data: selected, loading: projectLoading, error: projectError } = project
const search = ref('')
const filter = ref('')
const status = ref<ProjectStatusFilter>('ALL')
const sections = { projects: '项目', teams: '小组', employees: '经销商员工', salespeople: '厂家业务员' }
const section = ref<keyof typeof sections>('projects')
const counts = computed(() => (dealers.value ?? []).reduce((total, dealer) => {
  total.employeeCount += dealer.employeeCount
  total.teamCount += dealer.teamCount
  total.projectCount += dealer.projectCount
  total.designingCount += dealer.designingCount
  total.deliveringCount += dealer.deliveringCount
  total.completedCount += dealer.completedCount
  return total
}, { employeeCount: 0, teamCount: 0, projectCount: 0, designingCount: 0, deliveringCount: 0, completedCount: 0 }))

function matches(query: string, ...fields: (string | null | undefined)[]) {
  const term = query.trim().toLowerCase()
  return !term || fields.some(field => field?.toLowerCase().includes(term))
}
const visibleDealers = computed(() => dealers.value?.filter(item => matches(search.value, item.name, item.ownerDisplayName, item.ownerUsername)))
const staff = computed(() => new Map(detail.value?.employees.map(person => [person.userId, person])))
const groups = computed(() => new Map(detail.value?.teams.map(team => [team.teamId, team.name])))
function staffName(userId: string) {
  const person = staff.value.get(userId)
  return person?.displayName || person?.username || '成员不可用'
}
const projects = computed(() => detail.value?.projects.filter(item => (status.value === 'ALL' || status.value === item.status)
  && matches(filter.value, item.name, item.leaderName, ...item.teamIds.map(id => groups.value.get(id)))))
const teams = computed(() => detail.value?.teams.filter(team => matches(filter.value, team.name, ...team.memberUserIds.map(staffName))))
const people = computed(() => (section.value === 'employees' ? detail.value?.employees : detail.value?.salespeople)
  ?.filter(person => matches(filter.value, person.displayName, person.username)))
const statusLabel = (value: string) => projectStatusOptions.find(option => option.value === value)?.label ?? '阶段未知'

function resetFilters() {
  projectId.value = ''
  filter.value = ''
  status.value = 'ALL'
}
watch(() => user.value?.userId, () => { workspaceId.value = ''; search.value = '' })
watch(() => [authorized.value, route.query.workspaceId, dealers.value] as const, ([admin, requested, areas]) => {
  if (admin && typeof requested === 'string' && areas?.some(area => area.workspaceId === requested)) workspaceId.value = requested
}, { immediate: true })
watch(workspaceId, () => { section.value = 'projects'; resetFilters() }, { flush: 'sync' })
watch(section, resetFilters)
watch([filter, status], () => { projectId.value = '' })
function refresh() {
  projectId.value = ''
  if (workspaceId.value) area.reload()
  else list.reload()
}
// 标签页隐藏时收起客户需求，返回后由管理员重新展开。
function clearHiddenProject() {
  if (document.hidden) projectId.value = ''
}
onMounted(() => document.addEventListener('visibilitychange', clearHiddenProject))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', clearHiddenProject))
</script>

<template>
  <div class="@container mx-auto w-full max-w-6xl p-4 text-sm sm:p-6 lg:p-8">
    <p v-if="!authorized" class="border border-line p-6 text-muted">仅系统管理员可查看经销区监管。</p>
    <template v-else>
      <header class="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div class="flex items-center gap-3">
            <h1 class="text-xl font-semibold">经销区监管</h1>
            <span class="flex items-center gap-1 bg-accent-tint px-2 py-1 text-xs text-accent-ink"><AppIcon name="eye" size="4" />只读</span>
          </div>
        </div>
        <button type="button" class="flex items-center gap-1.5 border border-line px-3 py-2 hover:bg-bg disabled:opacity-50"
          :disabled="loading || areaLoading" @click="refresh"><AppIcon name="reset" size="4" />刷新</button>
      </header>

      <p v-if="loading" role="status" class="py-8 text-center text-muted">正在读取经销区…</p>
      <p v-else-if="error" role="alert" class="border border-red-200 bg-red-50 p-4 text-red-800">
        {{ error }} <button class="ml-2 underline" @click="list.reload">重新加载</button>
      </p>
      <p v-else-if="!dealers?.length" class="border border-dashed border-line p-10 text-center text-muted">暂无经销区</p>
      <template v-else-if="!workspaceId">
        <div class="mb-6 grid items-center gap-5 border-y border-line bg-bg p-4 @3xl:grid-cols-2">
          <dl class="grid grid-cols-4 gap-3">
            <div v-for="(value, label) in { 经销区: dealers.length, 员工: counts.employeeCount, 小组: counts.teamCount, 项目: counts.projectCount }" :key="label">
              <dt class="text-xs text-muted">{{ label }}</dt>
              <dd class="mt-1 text-2xl font-semibold tabular-nums">{{ value }}</dd>
            </div>
          </dl>
          <DealerOversightProgress :counts="counts" />
        </div>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-semibold">经销区列表 · {{ visibleDealers?.length }}</h2>
          <input v-model="search" type="search" aria-label="搜索经销区或主号" placeholder="搜索经销区、主号姓名或账号"
            class="w-full min-w-0 border border-line px-3 py-2 @lg:w-72">
        </div>
        <p v-if="!visibleDealers?.length" class="border border-dashed border-line p-8 text-center text-muted">没有匹配的经销区或主号</p>
        <ul v-else class="divide-y divide-line border-y border-line">
          <li v-for="item in visibleDealers" :key="item.workspaceId">
            <button type="button" class="grid w-full min-w-0 items-center gap-4 py-4 text-left hover:bg-bg @3xl:grid-cols-[1fr_1.35fr_auto] @3xl:px-3"
              :aria-label="'查看' + item.name" @click="workspaceId = item.workspaceId">
              <span class="block min-w-0 break-all">
                <span class="font-semibold">{{ item.name }}</span>
                <span class="mt-1 block text-xs text-muted">主号 {{ item.ownerDisplayName }} · {{ item.ownerUsername }}
                  <span v-if="item.ownerStatus !== 'active'" class="text-red-700">已停用</span>
                </span>
                <span class="mt-2 block text-xs text-muted">员工 {{ item.employeeCount }} · 小组 {{ item.teamCount }} · 厂家业务员 {{ item.salespersonCount }}</span>
              </span>
              <DealerOversightProgress :counts="item" />
              <span class="flex items-center justify-between gap-2 font-medium text-accent-ink">{{ item.projectCount }} 个项目 <AppIcon name="arrowRight" size="4" /></span>
            </button>
          </li>
        </ul>
      </template>
      <template v-else>
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" class="flex items-center gap-1.5 py-2 font-medium text-accent-ink hover:underline"
            @click="workspaceId = ''"><AppIcon name="arrowLeft" size="4" />全部经销区</button>
          <select v-model="workspaceId" aria-label="切换经销区" class="min-w-0 max-w-full border border-line bg-white px-3 py-2">
            <option v-for="item in dealers" :key="item.workspaceId" :value="item.workspaceId">{{ item.name }}</option>
          </select>
        </div>
        <p v-if="areaLoading" role="status" class="py-8 text-center text-muted">正在读取经销区详情…</p>
        <p v-else-if="areaError" role="alert" class="border border-red-200 bg-red-50 p-4 text-red-800">
          {{ areaError }} <button class="ml-2 underline" @click="area.reload">重新加载</button>
        </p>
        <template v-else-if="detail">
          <div class="grid items-center gap-4 border-y border-line bg-bg p-4 @3xl:grid-cols-2">
            <div class="min-w-0 break-all">
              <h2 class="text-lg font-semibold">{{ detail.overview.name }}</h2>
              <p class="mt-1 text-xs leading-5 text-muted">
                主号 {{ detail.overview.ownerDisplayName }} · {{ detail.overview.ownerUsername }}
                <span v-if="detail.overview.ownerStatus !== 'active'" class="text-red-700">已停用</span>
              </p>
              <p class="mt-1 text-xs leading-5 text-muted">在用员工 {{ detail.overview.activeEmployeeCount }} / {{ detail.overview.employeeCount }}</p>
            </div>
            <div>
              <DealerOversightProgress :counts="detail.overview" />
              <NuxtLink :to="{ path: '/workspace/project-activity', query: { workspaceId } }"
                class="mt-2 inline-block text-sm font-semibold text-accent-ink hover:underline">查看本区项目动态</NuxtLink>
            </div>
          </div>
          <nav aria-label="经销区信息" class="mt-4 flex flex-wrap gap-1 border-b border-line">
            <button v-for="(name, key) in sections" :key="key" type="button" :aria-pressed="section === key"
              :class="section === key ? 'border-accent font-semibold text-accent-ink' : 'border-transparent text-muted hover:bg-bg'"
              class="border-b-2 px-3 py-2.5" @click="section = key">{{ name }} · {{ detail[key].length }}</button>
          </nav>
          <div class="my-4 flex flex-wrap gap-2">
            <input v-model="filter" type="search" :aria-label="'搜索' + sections[section]" class="min-w-0 flex-1 border border-line px-3 py-2 @2xl:max-w-md"
              :placeholder="section === 'projects' ? '搜索项目、负责人或小组' : section === 'teams' ? '搜索小组或组员姓名' : '搜索姓名或账号'">
            <select v-if="section === 'projects'" v-model="status" aria-label="项目阶段" class="border border-line bg-white px-2 py-2">
              <option value="ALL">全部阶段</option>
              <option v-for="option in projectStatusOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </div>
          <template v-if="section === 'projects'">
            <p v-if="!projects?.length" class="py-6 text-center text-muted">{{ detail.projects.length ? '没有匹配的项目' : '本区暂无项目' }}</p>
            <article v-for="item in projects" :key="item.projectId" :aria-label="item.name" class="border-t border-line last:border-b">
              <button type="button" :aria-expanded="projectId === item.projectId" :aria-label="(projectId === item.projectId ? '收起' : '查看') + item.name + '详情'"
                class="flex w-full items-center justify-between gap-3 py-4 text-left hover:bg-bg @xl:px-3"
                @click="projectId = projectId === item.projectId ? '' : item.projectId">
                <span class="min-w-0 break-all">
                  <span class="flex flex-wrap items-center gap-2">
                    <strong class="font-semibold">{{ item.name }}</strong>
                    <span class="px-2 py-0.5 text-xs" :class="item.status === 'COMPLETED' ? 'bg-green/10 text-green' : item.status === 'DELIVERING' ? 'bg-blue/10 text-blue' : 'bg-accent-tint text-accent-ink'">{{ statusLabel(item.status) }}</span>
                  </span>
                  <span class="mt-1 block text-xs leading-5 text-muted">项目负责人 {{ item.leaderName || '未指定' }} · {{ item.memberCount }} 人 · {{ item.floorCount }} 个楼层</span>
                  <span class="block text-xs leading-5 text-muted">指派小组 {{ item.teamIds.map(id => groups.get(id)).filter(Boolean).join('、') || '无' }} · 更新于 {{ item.updatedAt.replace('T', ' ').slice(0, 16) }}</span>
                </span>
                <AppIcon name="chevronDown" :class="{ 'rotate-180': projectId === item.projectId }" size="4" />
              </button>
              <template v-if="projectId === item.projectId">
                <p v-if="projectLoading" role="status" class="bg-bg p-4 text-muted">正在读取项目详情…</p>
                <p v-else-if="projectError" role="alert" class="bg-red-50 p-4 text-red-800">
                  {{ projectError }} <button class="ml-2 underline" @click="project.reload">重新加载</button>
                </p>
                <div v-else-if="selected?.projectId === item.projectId">
                  <NuxtLink :to="{ path: '/workspace/project-activity', query: { workspaceId, projectId: item.projectId, range: 'all' } }"
                    class="inline-block px-3 py-2 text-sm font-semibold text-accent-ink hover:underline">查看项目时间线</NuxtLink>
                  <DealerOversightProject :project="selected" />
                </div>
              </template>
            </article>
          </template>
          <template v-else-if="section === 'teams'">
            <p v-if="!teams?.length" class="py-6 text-center text-muted">{{ detail.teams.length ? '没有匹配的小组' : '本区暂无小组' }}</p>
            <article v-for="team in teams" :key="team.teamId" :aria-label="team.name" class="break-all border-t border-line py-4 last:border-b">
              <h3 class="font-semibold">{{ team.name }} <span class="ml-2 text-xs font-normal text-muted">{{ team.memberUserIds.length }} 人</span></h3>
              <p class="mt-2 text-accent-ink">小组组长 {{ staffName(team.leaderUserId) }}</p>
              <p class="mt-1 leading-6 text-muted">全组成员 {{ team.memberUserIds.map(staffName).join('、') }}</p>
            </article>
          </template>
          <template v-else>
            <p v-if="section === 'salespeople'" class="mb-3 text-xs leading-5 text-muted">这里列出已分配给本区的厂家业务员。实际参与人员见各项目的成员名单。</p>
            <p v-if="!people?.length" class="py-6 text-center text-muted">{{ filter ? '没有匹配的账号' : '暂无' + sections[section] }}</p>
            <ul v-else class="divide-y divide-line border-y border-line">
              <li v-for="person in people" :key="person.userId" class="flex flex-wrap items-center gap-2 break-all py-3">
                <span class="font-medium">{{ person.displayName }}</span>
                <span class="text-xs text-muted">{{ person.username }}</span>
                <span class="ml-auto text-xs" :class="person.status === 'active' ? 'text-green' : 'text-red-700'">{{ person.status === 'active' ? '在用' : '已停用' }}</span>
              </li>
            </ul>
          </template>
        </template>
      </template>
    </template>
  </div>
</template>
