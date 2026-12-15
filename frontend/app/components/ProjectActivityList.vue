<script setup lang="ts">
import { projectActivityTypes, type ProjectActivityItem } from '~/composables/useProjectActivity'
import { projectOverviewRoute } from '~/utils/projectBenchRoutes'

const props = defineProps<{ items: ProjectActivityItem[], compact?: boolean, showProject?: boolean, oversight?: boolean }>()
const workspace = useWorkspaceStore()
const zone = 'Asia/Shanghai'
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const date = new Intl.DateTimeFormat('zh-CN', { timeZone: zone, year: 'numeric', month: 'long', day: 'numeric' })
const stages: Record<string, string> = { DESIGNING: '设计中', DELIVERING: '交付中', COMPLETED: '已完成' }

const groups = computed(() => {
  const now = Date.now()
  const today = calendar.format(now)
  const yesterday = calendar.format(now - 86_400_000)
  const grouped = new Map<string, ProjectActivityItem[]>()
  for (const item of props.items) {
    const time = new Date(item.occurredAt)
    const day = calendar.format(time)
    const title = day === today ? '今天' : day === yesterday ? '昨天' : props.compact ? '更早' : date.format(time)
    const items = grouped.get(title)
    if (items) items.push(item)
    else grouped.set(title, [item])
  }
  return [...grouped]
})

function action(item: ProjectActivityItem) {
  switch (item.type) {
    case 'PROJECT_CREATED': return '创建了项目'
    case 'STATUS_CHANGED': return '将项目阶段更新为' + (stages[item.detail || ''] || '新阶段')
    case 'MEMBERS_ADDED': return `添加了 ${item.detail} 位项目成员`
    case 'MEMBERS_REMOVED': return `移除了 ${item.detail} 位项目成员`
    case 'LEADER_CHANGED': return '更换了项目负责人'
    case 'QUOTATION_CONFIRMED': return `确认了第 ${item.detail} 版报价`
    default: return projectActivityTypes[item.type]
  }
}

function projectLink(item: ProjectActivityItem) {
  if (props.oversight) return
  const project = workspace.projects.find(project => project.projectId === item.projectId)
  const floorId = project?.floors.find(floor => floor.floorId === item.floorId)?.floorId || project?.floors[0]?.floorId
  if (floorId) return projectOverviewRoute(floorId)
}

function displayTime(value: string) {
  return clock.format(new Date(value))
}
</script>

<template>
  <div :class="compact ? 'space-y-2' : 'space-y-3'">
    <div v-for="[label, records] in groups" :key="label">
      <p class="text-xs font-semibold text-muted" :class="compact ? 'mb-1' : 'mb-2'">{{ label }}</p>
      <ol :class="compact ? 'space-y-2' : 'divide-y divide-line border-y border-line'">
        <li v-for="item in records" :key="item.id" data-testid="project-activity-item"
          :class="compact ? 'text-xs' : 'py-3 text-sm'" class="wrap-break-word">
          <p class="leading-5">
            <span v-if="showProject" :class="{ block: !compact }">
              <NuxtLink v-if="projectLink(item)" :to="projectLink(item)" class="font-semibold text-accent-ink hover:underline">
                {{ item.projectName }}
              </NuxtLink>
              <span v-else class="font-semibold">{{ item.projectName }}</span>
              <span v-if="compact" class="mx-1 text-muted" aria-hidden="true">·</span>
            </span>
            <strong v-if="item.actorName" class="font-semibold">{{ item.actorName }} </strong>{{ action(item) }}<span v-if="item.floorName"> · {{ item.floorName }}</span>
          </p>
          <time :datetime="item.occurredAt" class="block text-xs text-muted">
            {{ label === '更早' ? date.format(new Date(item.occurredAt)) + ' ' : '' }}{{ displayTime(item.occurredAt) }}
          </time>
        </li>
      </ol>
    </div>
  </div>
</template>
