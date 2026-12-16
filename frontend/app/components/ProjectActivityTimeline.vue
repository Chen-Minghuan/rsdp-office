<script setup lang="ts">
import { projectActivityTypes, type ProjectActivityItem } from '~/composables/useProjectActivity'

const props = defineProps<{ projectId: string }>()
const timelineItemLimit = 10
const { items, error, loading, reload } = useProjectActivity(() => ({
  projectId: props.projectId,
  allDates: true,
  limit: timelineItemLimit,
}))
const recentItems = computed(() => items.value.slice(0, timelineItemLimit))
const timelineHidden = ref(false)

const timeZone = 'Asia/Shanghai'
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
const clock = new Intl.DateTimeFormat('zh-CN', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const date = new Intl.DateTimeFormat('zh-CN', { timeZone, year: 'numeric', month: 'long', day: 'numeric' })
const stages: Record<string, string> = { DESIGNING: '设计中', DELIVERING: '交付中', COMPLETED: '已完成' }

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

function actionText(item: ProjectActivityItem) {
  return action(item) + (item.floorName ? ` · ${item.floorName}` : '')
}

function dayLabel(value: string) {
  const time = new Date(value)
  const now = Date.now()
  const day = calendar.format(time)
  if (day === calendar.format(now)) return '今天'
  if (day === calendar.format(now - 86_400_000)) return '昨天'
  return date.format(time)
}

function displayTime(value: string) {
  return clock.format(new Date(value))
}

/** 鼠标纵向滚轮在时间线内横向翻阅；到达两端后不拦截页面滚动。 */
function onTimelineWheel(event: WheelEvent) {
  const track = event.currentTarget as HTMLElement
  const maxScrollLeft = track.scrollWidth - track.clientWidth
  if (maxScrollLeft <= 0) return
  const rawDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
  const deltaUnit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? track.clientWidth : 1
  const delta = rawDelta * deltaUnit
  if (!delta) return
  const nextScrollLeft = Math.max(0, Math.min(maxScrollLeft, track.scrollLeft + delta))
  if (nextScrollLeft === track.scrollLeft) return
  event.preventDefault()
  track.scrollLeft = nextScrollLeft
}
</script>

<template>
  <section class="min-w-0 max-w-full overflow-hidden border-y border-line py-3" aria-label="项目时间线">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-3">
        <h3 class="font-semibold text-accent-ink">项目时间线</h3>
        <button type="button" class="grid size-7 cursor-pointer place-items-center rounded text-accent-ink hover:bg-accent-tint focus-visible:outline-2 focus-visible:outline-accent"
          :aria-label="timelineHidden ? '显示项目时间线' : '隐藏项目时间线'" aria-controls="project-activity-timeline-content"
          :aria-expanded="!timelineHidden" data-testid="project-activity-toggle" @click="timelineHidden = !timelineHidden">
          <span aria-hidden="true" class="timeline-toggle-triangle" :class="{ 'is-hidden': timelineHidden }"
            data-testid="project-activity-toggle-icon" />
        </button>
      </div>
      <div class="flex gap-3 text-sm">
        <button type="button" class="text-accent-ink hover:underline" :disabled="loading" @click="reload">刷新</button>
        <NuxtLink :to="{ path: '/workspace/project-activity', query: { projectId, range: 'all' } }"
          class="text-accent-ink hover:underline">筛选此项目的动态</NuxtLink>
      </div>
    </div>
    <div v-if="!timelineHidden" id="project-activity-timeline-content">
      <ol v-if="recentItems.length" class="timeline-track mt-2 flex w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain"
        aria-label="最近项目动态" data-testid="project-activity-timeline-track" @wheel="onTimelineWheel">
        <li v-for="(item, index) in recentItems" :key="item.id" data-testid="project-activity-item"
          class="relative flex h-40 w-56 max-w-56 shrink-0 flex-col justify-center pl-4 pr-5 text-sm">
          <span aria-hidden="true" class="timeline-dot absolute left-0 top-1/2 size-2.5 -translate-y-1/2 rounded-full"
            :class="index === 0 ? 'bg-accent' : 'bg-neutral-400'" />
          <span v-if="index < recentItems.length - 1" aria-hidden="true"
            class="absolute left-3.5 right-0 top-1/2 h-px bg-line" />
          <div class="flex h-1/2 flex-col justify-end pb-4">
            <time v-if="index % 2 === 0" :datetime="item.occurredAt"
              class="block whitespace-nowrap text-xs tabular-nums text-muted">
              {{ dayLabel(item.occurredAt) }} {{ displayTime(item.occurredAt) }}
            </time>
            <div v-else>
              <p class="line-clamp-2 wrap-break-word leading-5" :title="actionText(item)">
                {{ actionText(item) }}
              </p>
              <p class="mt-1 truncate text-xs text-muted"
                data-testid="project-activity-actor">{{ item.actorName || '—' }}</p>
            </div>
          </div>
          <div class="flex h-1/2 flex-col justify-start pt-4">
            <div v-if="index % 2 === 0">
              <p class="line-clamp-2 wrap-break-word leading-5" :title="actionText(item)">
                {{ actionText(item) }}
              </p>
              <p class="mt-1 truncate text-xs text-muted"
                data-testid="project-activity-actor">{{ item.actorName || '—' }}</p>
            </div>
            <time v-else :datetime="item.occurredAt"
              class="block whitespace-nowrap text-xs tabular-nums text-muted">
              {{ dayLabel(item.occurredAt) }} {{ displayTime(item.occurredAt) }}
            </time>
          </div>
        </li>
      </ol>
      <p v-if="error" role="alert" class="mt-2 text-sm text-red-800">{{ error }} <button class="underline" @click="reload">重试</button></p>
      <p v-else-if="loading || !recentItems.length" role="status" class="mt-2 text-sm text-muted">{{ loading ? '正在读取动态…' : '暂无项目动态' }}</p>
    </div>
  </section>
</template>

<style scoped>
.timeline-dot { border-radius: 9999px !important; }
.timeline-toggle-triangle {
  width: 0;
  height: 0;
  border-right: 4px solid transparent;
  border-left: 4px solid transparent;
  border-top: 6px solid currentColor;
}
.timeline-toggle-triangle.is-hidden { transform: rotate(-90deg); }
.timeline-track { scrollbar-width: none; -ms-overflow-style: none; }
.timeline-track::-webkit-scrollbar { display: none; width: 0; height: 0; }
</style>
