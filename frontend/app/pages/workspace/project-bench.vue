<script setup lang="ts">
import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

import { projectStatusOptions, type ProjectStatusFilter } from '~/utils/projectStatus'

const workspace = useWorkspaceStore()
const { isProjectDrawing, isProjectOverview } = useWorkspaceNavigation()
const { canCreateProject } = useAuth()
const isProjectList = computed(() => !isProjectDrawing.value && !isProjectOverview.value)
const createSidebarVisible = ref(false)
const activeStatus = ref<ProjectStatusFilter>('ALL')
// 列表视图每次进入时重取项目列表：方案确认/失效、新增楼层后阶段与进度由后端重新派生。
onMounted(() => {
  if (isProjectList.value) void workspace.refreshProjects()
})
// 阶段卡片与 projectStatusOptions 一一对应（设计中/交付中/已完成），均可点击筛选
const statusCards = computed(() => [
  { value: 'ALL' as const, label: '全部项目', count: workspace.projects.length as number | null },
  ...projectStatusOptions.map(option => ({ value: option.value as ProjectStatusFilter, label: option.label, count: workspace.projects.filter(project => project.status === option.value).length as number | null })),
])
</script>

<template>
  <div class="relative flex h-full min-h-0 flex-col  p-4 lg:p-5" data-testid="project-bench-page">
    <button
      v-if="isProjectList && canCreateProject && !createSidebarVisible"
      type="button"
      class="absolute right-4 top-4 z-20 inline-flex items-center gap-2 rounded-lg bg-[#693299] px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-[#55277e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:right-5 lg:top-5"
      aria-controls="project-create-sidebar"
      aria-expanded="false"
      data-testid="project-create-restore"
      @click="createSidebarVisible = true"
    >
      <AppIcon name="plus" size="4" />
      新建项目
    </button>

    <div v-if="isProjectOverview && workspace.projects.length && workspace.currentProject && workspace.currentFloorId" class="flex min-h-0 flex-1 flex-col xl:flex-row">
      <div class="project-bench-scroll flex min-w-0 flex-col xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <header class="flex flex-none flex-wrap items-center justify-between gap-3">
          <NuxtLink :to="projectBenchPath" class="inline-flex items-center gap-1.5 border border-transparent px-3 py-1 text-sm font-semibold text-accent-ink hover:bg-accent-tint">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true" data-slot="icon" class="shrink-0" style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;"><path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18"></path></svg>
            返回项目列表
          </NuxtLink>
        </header>
        <ProjectBenchOverview class="flex-none" :project="workspace.currentProject" :floor-id="workspace.currentFloorId" />
      </div>
      <aside
        class="mt-5 w-full shrink-0 border-t border-line pt-5 xl:ml-5 xl:mt-0 xl:h-full xl:w-[240px] xl:overflow-y-auto xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0 2xl:w-[270px]"
        aria-label="项目总览侧栏"
        data-testid="project-overview-sidebar"
      >
        <ProjectRequirementsPanel />
      </aside>
    </div>

    <header v-else-if="isProjectDrawing" class="flex flex-none flex-wrap items-center justify-between gap-3">
      <NuxtLink :to="projectBenchPath" class="inline-flex items-center gap-1.5 border border-transparent px-3 py-1 text-sm font-semibold text-accent-ink hover:bg-accent-tint">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true" data-slot="icon" class="shrink-0" style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;"><path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18"></path></svg>
        返回项目列表
      </NuxtLink>
      <NuxtLink v-if="workspace.currentFloorId" :to="projectOverviewRoute(workspace.currentFloorId)" class="border border-accent-line px-3 py-1 text-sm font-semibold text-accent-ink hover:bg-accent-tint">项目总览</NuxtLink>
    </header>

    <div v-if="isProjectList" class="flex min-h-0 flex-1 flex-col xl:flex-row">
      <div class="project-bench-scroll flex min-w-0 flex-col overflow-y-auto xl:min-h-0 xl:flex-1">
        <section class="relative z-0 mb-[5px] grid flex-none grid-cols-2 md:grid-cols-4" aria-label="项目阶段筛选">
          <button v-for="card in statusCards" :key="card.value" type="button" class="flex h-[95px] min-w-0 flex-col justify-center bg-[#eeeeee] px-6 text-left text-[#242424] transition-colors hover:bg-[#e7e7e7] focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:h-[99px] sm:px-7"
            :aria-pressed="activeStatus === card.value" :disabled="card.count === null" @click="card.count !== null && (activeStatus = card.value)">
            <span class="block text-xs leading-5">{{ card.label }}</span>
            <span class="mt-3 block text-[32px] font-medium leading-none tracking-[-0.03em]">{{ card.count !== null && workspace.initialized && !workspace.error ? card.count : '—' }}</span>
          </button>
        </section>
        <ProjectEmptyState v-if="!workspace.projects.length" external-create-entry />
        <ProjectBenchList v-else class="min-h-0 flex-1" :status-filter="activeStatus" />
      </div>
      <ProjectCreateSidebar v-if="canCreateProject" v-show="createSidebarVisible" class="mt-5 w-full shrink-0 xl:ml-5 xl:mt-0 xl:h-full xl:w-[320px] 2xl:w-[360px]" @hide="createSidebarVisible = false" />
    </div>

    <ProjectEmptyState v-else-if="!workspace.projects.length" />
    <div v-else-if="isProjectDrawing && workspace.currentFloorId" class="min-h-0 flex-1">
      <ProjectDrawingRecognition :key="workspace.currentFloorId" />
    </div>
  </div>
</template>

<style scoped>
.project-bench-scroll {
  -ms-overflow-style: none;
  scrollbar-width: none;
}

.project-bench-scroll::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
</style>
