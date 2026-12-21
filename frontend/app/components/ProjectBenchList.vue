<script setup lang="ts">
import type { ProjectBudget, ProjectStatus, WorkspaceProject } from '~/types/workspace'
import { projectOverviewRoute } from '~/utils/projectBenchRoutes'
import { projectStatusOptions, type ProjectStatusFilter } from '~/utils/projectStatus'

const props = withDefaults(defineProps<{ statusFilter?: ProjectStatusFilter }>(), { statusFilter: 'ALL' })

// 项目树由应用外壳加载，只有本列表展示时才单独读取预算。
const workspace = useWorkspaceStore()
const { storageScope } = useAuth()
const api = useWorkspaceApi()
const budgetByProject = ref<Record<string, ProjectBudget>>({})
const budgetsLoading = ref(false)
const updatingStatus = ref<Record<string, boolean>>({})
const statusError = ref('')
const projectKeys = computed(() => workspace.projects.map(project => project.projectId).join(','))

watch([projectKeys, storageScope], async ([projects, scope], _previous, onCleanup) => {
  budgetByProject.value = {}
  budgetsLoading.value = !!projects
  if (!projects) return

  let current = true
  onCleanup(() => { current = false })
  try {
    const budgets = await api.listProjectBudgets()
    if (current && scope === storageScope.value) budgetByProject.value = budgets ?? {}
  } catch {
    // An unavailable budget must not hide projects or prevent opening them.
  } finally {
    if (current && scope === storageScope.value) budgetsLoading.value = false
  }
}, { immediate: true })

const search = ref('')
const sortKey = ref<'name' | 'floors'>('name')
const activeWorkspace = ref('ALL')

const sortOptions = [
  { value: 'name', label: '名称' },
  { value: 'floors', label: '楼层数' },
] as const

/** 系统管理员巡查：允许跨工作区查看与筛选。 */
const auditView = computed(() => workspace.projects.some(project => project.auditView))
const workspaceOptions = computed(() => {
  const options = new Map<string, string>()
  for (const project of workspace.projects) {
    const id = project.workspaceId ?? ''
    if (!options.has(id)) options.set(id, project.workspaceName || '未归属工作区')
  }
  return [...options].map(([value, label]) => ({ value, label }))
})

function leaderName(project: WorkspaceProject) {
  return project.leader ? project.leader.displayName || project.leader.username : ''
}

/** 交付中区域占比：楼层方案已确认的区域 / 全部区域；无区域或旧接口未返回时为 null。 */
function progressPercent(project: WorkspaceProject) {
  if (project.zoneTotal == null || project.zoneDelivered == null || project.zoneTotal === 0) return null
  return Math.min(100, Math.round((project.zoneDelivered / project.zoneTotal) * 100))
}

async function openProject(project: WorkspaceProject) {
  const firstFloor = [...project.floors].sort((a, b) => a.sortOrder - b.sortOrder)[0]
  if (!firstFloor || workspace.switching) return
  await navigateTo(projectOverviewRoute(firstFloor.floorId))
}

async function changeStatus(project: WorkspaceProject, event: Event) {
  const select = event.target as HTMLSelectElement
  const previous = project.status
  const scope = storageScope.value
  const next = select.value as ProjectStatus
  if (updatingStatus.value[project.projectId] || next === previous) return
  updatingStatus.value[project.projectId] = true
  statusError.value = ''
  try {
    await workspace.updateProjectStatus(project.projectId, next)
  } catch (error) {
    if (scope === storageScope.value) {
      select.value = previous
      statusError.value = error instanceof Error ? error.message : '项目阶段保存失败，请重试'
    }
  } finally {
    updatingStatus.value[project.projectId] = false
  }
}

const visibleProjects = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  const categoryProjects = props.statusFilter === 'ALL'
    ? workspace.projects : workspace.projects.filter(project => project.status === props.statusFilter)
  const scopedProjects = auditView.value && activeWorkspace.value !== 'ALL'
    ? categoryProjects.filter(project => (project.workspaceId ?? '') === activeWorkspace.value)
    : categoryProjects
  const filtered = keyword
    ? scopedProjects.filter(p =>
        p.projectName.toLowerCase().includes(keyword)
        || leaderName(p).toLowerCase().includes(keyword))
    : [...scopedProjects]
  const by: Record<typeof sortKey.value, (a: WorkspaceProject, b: WorkspaceProject) => number> = {
    name: (a, b) => a.projectName.localeCompare(b.projectName, 'zh'),
    floors: (a, b) => b.floors.length - a.floors.length,
  }
  return filtered.sort(by[sortKey.value])
})
</script>

<template>
  <section class="flex min-h-0 flex-col overflow-hidden border border-[#ececf0] bg-[#eeeeee]" aria-label="项目列表">
    <div class="flex flex-none flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-6">
      <div class="flex items-baseline gap-3">
        <h2 class="text-base font-semibold tracking-[-0.01em] text-[#25212a]">项目列表</h2>
        <span class="text-xs text-[#8a8490]">共 {{ workspace.projects.length }} 个项目</span>
      </div>
      <div class="flex flex-wrap items-center gap-2.5">
        <select v-if="auditView" v-model="activeWorkspace" aria-label="按工作区筛选" class="project-list-control border border-[#e7e4ea] bg-white px-3.5 py-2.5 text-sm text-[#5f5965]">
          <option value="ALL">全部工作区</option>
          <option v-for="option in workspaceOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <div class="relative">
          <AppIcon name="search" :size="4" class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9a94a0]" />
          <input
            v-model="search"
            type="search"
            aria-label="搜索项目名称"
            placeholder="搜索项目名称"
            class="project-list-control w-56 border border-[#e7e4ea] bg-white py-2.5 pl-10 pr-3 text-sm text-[#38323e] placeholder:text-[#aaa4af]"
          >
        </div>
        <select v-model="sortKey" aria-label="项目排序" class="project-list-control border border-[#e7e4ea] bg-white px-3.5 py-2.5 text-sm text-[#5f5965]">
          <option v-for="opt in sortOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </div>
    </div>

    <p v-if="statusError" role="alert" class="border-t border-red-100 bg-red-50 px-6 py-3 text-sm text-red-700">{{ statusError }}</p>

    <p v-if="workspace.error" role="alert" class="border-t border-[#e9e6ec] bg-white px-6 py-6 text-sm text-red-700">{{ workspace.error }}</p>
    <p v-else-if="!workspace.initialized" class="border-t border-[#e9e6ec] bg-white px-6 py-10 text-center text-sm text-muted">正在加载项目…</p>
    <p v-else-if="!workspace.projects.length" class="border-t border-[#e9e6ec] bg-white px-6 py-10 text-center text-sm text-muted">当前账号暂无可访问项目</p>
    <p v-else-if="!visibleProjects.length" class="border-t border-[#e9e6ec] bg-white px-6 py-10 text-center text-sm text-muted">{{ search.trim() ? '没有匹配的项目，换个关键词试试。' : auditView && activeWorkspace !== 'ALL' ? '当前工作区暂无项目。' : '当前分类暂无项目。' }}</p>
    <div v-else class="relative min-h-0 flex-1 overflow-auto border-t border-[#e9e6ec]">
      <table class="w-full min-w-[900px] border-collapse text-left">
        <thead class="sticky top-0 z-10 bg-white">
          <tr class="text-xs text-[#8a8490]">
            <th scope="col" class="w-[25%] px-6 py-3 text-left font-normal">项目名</th>
            <th v-if="auditView" scope="col" class="px-4 py-3 font-normal">所属工作区</th>
            <th scope="col" class="w-[12%] px-4 py-3 font-normal">负责人</th>
            <th scope="col" class="w-[9%] px-4 py-3 font-normal">楼层数</th>
            <th scope="col" class="w-[13%] px-4 py-3 font-normal">项目阶段</th>
            <th scope="col" class="w-[22%] px-4 py-3 font-normal">进度</th>
            <th scope="col" class="px-4 py-3 font-normal">项目预算</th>
            <th scope="col" class="w-14 px-4 py-3"><span class="sr-only">进入项目</span></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="project in visibleProjects"
            :key="project.projectId"
            class="project-list-row group border-t border-[#ececf0] bg-[#eeeeee] transition-colors hover:bg-white"
          >
            <td class="px-6 py-4 text-left">
              <button type="button" class="flex w-full min-w-0 items-center gap-2 text-left hover:text-[#693299] disabled:opacity-50" :aria-label="`进入项目 ${project.projectName}`" :disabled="!project.floors.length || workspace.switching" @click="openProject(project)">
                <span class="truncate text-base font-semibold leading-6 tracking-[-0.01em]">{{ project.projectName }}</span>
                <span v-if="project.projectId === workspace.currentProjectId" class="project-current-badge flex-none border border-bronze/30 bg-white/70 px-1.5 py-px text-[11px] leading-4 text-bronze-dark">
                  当前
                </span>
              </button>
              <div v-if="project.collaborators.length" class="mt-1.5 text-xs text-[#948d9a]">协作 {{ project.collaborators.length }} 人</div>
            </td>
            <td v-if="auditView" class="px-4 py-4 text-sm">
              <span class="wrap-break-word">{{ project.workspaceName || '未归属工作区' }}</span>
            </td>
            <td class="px-4 py-4 text-sm">
              <span v-if="leaderName(project)">{{ leaderName(project) }}</span>
              <span v-else class="text-[#aaa4af]">—</span>
            </td>
            <td class="px-4 py-4 text-sm [font-variant-numeric:tabular-nums]">{{ project.floors.length }}</td>
            <td class="px-4 py-4 text-sm" @click.stop @keydown.stop>
              <select v-if="project.canManageStatus" :value="project.status" :disabled="updatingStatus[project.projectId]"
                :aria-label="`${project.projectName}的项目阶段`" class="project-status-select border border-[#e7e4ea] bg-white px-2 py-1.5 text-sm disabled:opacity-50" @change="changeStatus(project, $event)">
                <option v-for="option in projectStatusOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
              <span v-else>{{ projectStatusOptions.find(option => option.value === project.status)?.label }}</span>
            </td>
            <td
              class="px-4 py-4 text-sm [font-variant-numeric:tabular-nums]"
              :title="progressPercent(project) !== null ? `进度 ${progressPercent(project)}%` : undefined"
            >
              <template v-if="progressPercent(project) !== null">
                <div
                  class="flex items-center gap-2"
                  role="progressbar"
                  :aria-valuenow="progressPercent(project) ?? undefined"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <span class="h-1.5 w-40 flex-none rounded-full bg-line" aria-hidden="true">
                    <span class="block h-full rounded-full bg-bronze transition-all" :style="{ width: `${progressPercent(project)}%` }" />
                  </span>
                  <span class="text-xs text-muted">{{ project.zoneDelivered }}/{{ project.zoneTotal }} 区域</span>
                </div>
              </template>
              <span v-else class="text-muted">—</span>
            </td>
            <td class="px-4 py-4 text-sm [font-variant-numeric:tabular-nums]">
              <span v-if="budgetsLoading" class="text-xs text-[#948d9a]">加载中…</span>
              <template v-else-if="budgetByProject[project.projectId]?.budgetTotal != null && budgetByProject[project.projectId]?.budgetStatus !== 'UNAVAILABLE'">
                <span>{{ money(budgetByProject[project.projectId].budgetTotal) }}</span>
                <span v-if="budgetByProject[project.projectId]?.budgetStatus === 'PENDING_PRICING'" class="ml-1 text-xs text-bronze-dark">待补价</span>
              </template>
              <span v-else class="text-[#aaa4af]">—</span>
            </td>
            <td class="px-4 py-4 text-right">
              <button
                type="button"
                class="inline-flex h-9 w-9 items-center justify-center text-[#8c8592] transition-colors hover:bg-white hover:text-[#693299] disabled:opacity-40"
                :aria-label="`查看项目 ${project.projectName}`"
                :disabled="!project.floors.length || workspace.switching"
                @click="openProject(project)"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true" class="h-5 w-5">
                  <path stroke-linecap="round" stroke-linejoin="round" d="m9 18 6-6-6-6" />
                </svg>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.project-list-control {
  border-radius: 9px !important;
}

.project-status-select {
  border-radius: 6px !important;
}

.project-current-badge {
  border-radius: 4px !important;
}

@media (prefers-reduced-motion: reduce) {
  .project-list-row {
    transition: none;
  }
}
</style>
