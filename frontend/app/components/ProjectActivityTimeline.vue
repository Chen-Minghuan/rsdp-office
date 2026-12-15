<script setup lang="ts">
const props = defineProps<{ projectId: string }>()
const expanded = ref(false)
const { items, error, loading, nextCursor, reload, more } = useProjectActivity(() =>
  expanded.value ? { projectId: props.projectId, allDates: true } : null,
)
</script>

<template>
  <details class="border-y border-line py-3" @toggle="expanded = ($event.target as HTMLDetailsElement).open">
    <summary class="cursor-pointer font-semibold text-accent-ink">项目时间线</summary>
    <div v-if="expanded" class="space-y-3 pt-3" aria-label="完整项目时间线">
      <div class="flex justify-end gap-3 text-sm">
        <button type="button" class="text-accent-ink hover:underline" :disabled="loading" @click="reload">刷新</button>
        <NuxtLink :to="{ path: '/workspace/project-activity', query: { projectId, range: 'all' } }"
          class="text-accent-ink hover:underline">筛选此项目的动态</NuxtLink>
      </div>
      <ProjectActivityList v-if="items.length" :items="items" />
      <p v-if="error" role="alert" class="text-sm text-red-800">{{ error }} <button class="underline" @click="items.length ? more() : reload()">重试</button></p>
      <p v-else-if="loading || !items.length" role="status" class="text-sm text-muted">{{ loading ? '正在读取动态…' : '暂无项目动态' }}</p>
      <button v-if="nextCursor && !error" type="button" class="border border-line px-3 py-2 text-sm text-accent-ink disabled:opacity-50"
        :disabled="loading" @click="more">加载更早记录</button>
    </div>
  </details>
</template>
