<script setup lang="ts">
const activityLimit = 5
const { items, loading, error, reload } = useProjectActivity(() => ({ limit: activityLimit, allDates: true }))
const recentItems = computed(() => items.value.slice(0, activityLimit))
</script>

<template>
  <section class="mb-2 border-t border-line px-2 py-2" aria-label="最近项目动态">
    <div class="mb-2 flex items-center justify-between gap-2">
      <h2 class="text-sm font-semibold">项目动态</h2>
      <NuxtLink to="/workspace/project-activity" class="text-xs text-accent-ink hover:underline">查看全部</NuxtLink>
    </div>
    <p v-if="error" class="text-xs text-muted">{{ error }} <button class="text-accent-ink underline" @click="reload">重试</button></p>
    <p v-else-if="!recentItems.length" role="status" class="text-xs text-muted">{{ loading ? '正在读取动态…' : '暂无项目动态' }}</p>
    <ProjectActivityList v-else :items="recentItems" compact show-project />
  </section>
</template>
