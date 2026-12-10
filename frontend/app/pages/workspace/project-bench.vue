<script setup lang="ts">
import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

import { projectStatusOptions, type ProjectStatusFilter } from '~/utils/projectStatus'

const workspace = useWorkspaceStore()
const { isProjectDrawing, isProjectOverview } = useWorkspaceNavigation()
const activeStatus = ref<ProjectStatusFilter>('ALL')
// 列表视图每次进入时重取项目列表：方案确认/失效、新增楼层后阶段与进度由后端重新派生。
onMounted(() => {
  if (!isProjectDrawing.value && !isProjectOverview.value) void workspace.refreshProjects()
})
// 阶段卡片与 projectStatusOptions 一一对应（设计中/交付中/已完成），均可点击筛选
const statusCards = computed(() => [
  { value: 'ALL' as const, label: '全部项目', count: workspace.projects.length as number | null },
  ...projectStatusOptions.map(option => ({ value: option.value as ProjectStatusFilter, label: option.label, count: workspace.projects.filter(project => project.status === option.value).length as number | null })),
])
</script>

<template>
  <div class="flex h-full min-h-0 flex-col  p-4 lg:p-5">
    <header v-if="isProjectDrawing || isProjectOverview" class="flex flex-none flex-wrap items-center justify-between gap-3">
      <NuxtLink :to="projectBenchPath" class="inline-flex items-center gap-1.5 border border-transparent px-3 py-1 text-sm font-semibold text-accent-ink hover:bg-accent-tint">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true" data-slot="icon" class="shrink-0" style="width: 14px; height: 14px; min-width: 14px; min-height: 14px;"><path stroke-linecap="round" stroke-linejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18"></path></svg>
        返回项目列表
      </NuxtLink>
      <NuxtLink v-if="isProjectDrawing && workspace.currentFloorId" :to="projectOverviewRoute(workspace.currentFloorId)" class="border border-accent-line px-3 py-1 text-sm font-semibold text-accent-ink hover:bg-accent-tint">项目总览</NuxtLink>
    </header>

    <section v-if="!isProjectDrawing && !isProjectOverview" class="grid flex-none grid-cols-2 gap-3 md:grid-cols-4" aria-label="项目阶段筛选">
      <button v-for="card in statusCards" :key="card.value" type="button" class="border p-4 text-left transition focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:p-5"
        :class="activeStatus === card.value ? 'border-accent bg-accent-tint text-accent-ink' : 'border-line bg-white hover:border-accent-line'"
        :aria-pressed="activeStatus === card.value" :disabled="card.count === null" @click="card.count !== null && (activeStatus = card.value)">
        <span class="block text-sm">{{ card.label }}</span>
        <span class="mt-2 block text-3xl font-bold tabular-nums">{{ card.count !== null && workspace.initialized && !workspace.error ? card.count : '—' }}</span>
      </button>
    </section>

    <ProjectEmptyState v-if="!workspace.projects.length" />
    <div v-else-if="isProjectDrawing && workspace.currentFloorId" class="min-h-0 flex-1">
      <ProjectDrawingRecognition :key="workspace.currentFloorId" />
    </div>
    <ProjectBenchOverview v-else-if="isProjectOverview && workspace.currentProject && workspace.currentFloorId" :project="workspace.currentProject" :floor-id="workspace.currentFloorId" />
    <ProjectBenchList v-else :status-filter="activeStatus" />
  </div>
</template>
