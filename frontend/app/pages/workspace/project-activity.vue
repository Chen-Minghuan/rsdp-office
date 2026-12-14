<script setup lang="ts">
import { projectActivityTypes, type ProjectActivityType } from '~/composables/useProjectActivity'
import { projectBenchPath } from '~/utils/projectBenchRoutes'

const route = useRoute()
const workspace = useWorkspaceStore()
const { user } = useAuth()
const oversight = computed(() => user.value?.role === 'ADMIN')
const activityOptions = computed(() => Object.entries(projectActivityTypes)
  .filter(([key]) => !oversight.value || key !== 'QUOTATION_CONFIRMED'))
const oversightWorkspace = computed(() => oversight.value && typeof route.query.workspaceId === 'string' ? route.query.workspaceId : '')
const pinnedProject = computed(() => typeof route.query.projectId === 'string' ? route.query.projectId : '')
const project = ref('')
const type = ref<ProjectActivityType | ''>('')
type ActivityRange = 'recent' | 'all' | 'custom'
const range = ref<ActivityRange>('recent')
const from = ref('')
const to = ref('')
const appliedDates = ref<{ from?: string, to?: string }>()
const dateError = ref('')
watch([pinnedProject, () => route.query.range, oversightWorkspace], ([id, initialRange]) => {
  project.value = id
  range.value = initialRange === 'all' ? 'all' : 'recent'
  appliedDates.value = undefined
  from.value = ''
  to.value = ''
  dateError.value = ''
}, { immediate: true })

const { items, loading, error, nextCursor, more, reload } = useProjectActivity(() => {
  if (oversight.value && !oversightWorkspace.value) return null
  return {
    workspaceId: oversightWorkspace.value || undefined,
    projectId: (oversight.value ? pinnedProject.value : project.value) || undefined,
    type: type.value || undefined,
    allDates: range.value === 'all',
    ...(range.value === 'custom' && appliedDates.value ? appliedDates.value : {}),
  }
})

const selectedProject = computed(() => workspace.projects.find(item => item.projectId === project.value))
const back = computed(() => oversight.value
  ? { path: '/admin/oversight', query: { workspaceId: oversightWorkspace.value || undefined } }
  : projectBenchPath)

function setRange(value: ActivityRange) {
  dateError.value = ''
  range.value = value
}

function applyDates() {
  if (!from.value && !to.value) {
    dateError.value = '请至少选择一个日期'
    return
  }
  if (from.value && to.value && from.value > to.value) {
    dateError.value = '起始日期不能晚于结束日期'
    return
  }
  dateError.value = ''
  appliedDates.value = { from: from.value || undefined, to: to.value || undefined }
}
</script>

<template>
  <div class="mx-auto w-full max-w-5xl space-y-5 p-4 lg:p-6">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-[25px] font-bold tracking-tight">{{ oversight ? '经销区项目动态' : '项目动态' }}</h1>
        <p v-if="selectedProject && !oversight" class="mt-1 text-sm text-muted">{{ selectedProject.projectName }}</p>
      </div>
      <NuxtLink :to="back" class="border border-accent-line px-3 py-2 text-sm font-semibold text-accent-ink hover:bg-accent-tint">
        {{ oversight ? '返回经销区监管' : '返回项目工作台' }}
      </NuxtLink>
    </header>

    <p v-if="oversight && !oversightWorkspace" class="border-y border-line py-4 text-sm text-muted">请先选择经销区。</p>
    <template v-else>
      <div class="space-y-3 border border-line bg-white p-3 sm:p-4" aria-label="动态筛选">
        <div class="flex flex-wrap items-end gap-3">
          <label v-if="!oversight" class="grid gap-1 text-sm">
            项目
            <select v-model="project" aria-label="项目" class="max-w-[17rem] border border-line px-2 py-1.5">
              <option value="">全部项目</option>
              <option v-if="project && !selectedProject" :value="project">当前项目</option>
              <option v-for="item in workspace.projects" :key="item.projectId" :value="item.projectId">{{ item.projectName }}</option>
            </select>
          </label>
          <label class="grid gap-1 text-sm">
            动态类型
            <select v-model="type" aria-label="动态类型" class="border border-line px-2 py-1.5">
              <option value="">全部类型</option>
              <option v-for="[key, label] in activityOptions" :key="key" :value="key">{{ label }}</option>
            </select>
          </label>
          <label class="grid gap-1 text-sm">
            时间范围
            <select :value="range" aria-label="时间范围" class="border border-line px-2 py-1.5"
              @change="setRange(($event.target as HTMLSelectElement).value as ActivityRange)">
              <option value="recent">最近 30 天</option>
              <option value="all">全部时间</option>
              <option value="custom">自定义日期</option>
            </select>
          </label>
          <button type="button" class="px-2 py-1.5 text-sm text-accent-ink hover:underline" :disabled="loading" @click="reload">刷新</button>
        </div>
        <form v-if="range === 'custom'" class="flex flex-wrap items-end gap-3" @submit.prevent="applyDates">
          <label class="grid gap-1 text-sm">开始日期 <input v-model="from" type="date" class="border border-line px-2 py-1.5"></label>
          <label class="grid gap-1 text-sm">结束日期 <input v-model="to" type="date" class="border border-line px-2 py-1.5"></label>
          <button type="submit" class="border border-accent bg-accent px-3 py-1.5 text-sm font-semibold text-white">应用日期</button>
          <p v-if="dateError" role="alert" class="text-sm text-red-800">{{ dateError }}</p>
        </form>
      </div>

      <section aria-label="动态记录" class="space-y-4">
        <ProjectActivityList v-if="items.length" :items="items" show-project :oversight="oversight" />
        <p v-if="error" role="alert" class="border-y border-line py-4 text-sm text-red-800">
          {{ error }} <button class="underline" @click="items.length ? more() : reload()">重试</button>
        </p>
        <p v-else-if="loading || !items.length" role="status" class="py-4 text-sm text-muted">
          {{ loading ? '正在读取动态…' : '该筛选范围内暂无动态' }}
        </p>
        <button v-if="nextCursor && !error" type="button" class="border border-line px-3 py-2 text-sm text-accent-ink disabled:opacity-50"
          :disabled="loading" @click="more">加载更早记录</button>
      </section>
    </template>
  </div>
</template>
