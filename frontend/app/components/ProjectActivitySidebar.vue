<script setup lang="ts">
const { items, loading, error, reload } = useProjectActivity(() => ({ limit: 5, allDates: true }))
</script>

<template>
  <section class="mb-3 border-y border-line px-2 py-3" aria-label="最近项目动态">
    <div class="mb-3 flex items-center justify-between gap-2">
      <h2 class="text-sm font-semibold">项目动态</h2>
      <NuxtLink to="/workspace/project-activity" class="text-xs text-accent-ink hover:underline">查看全部</NuxtLink>
    </div>
    <p v-if="error" class="text-xs text-muted">{{ error }} <button class="text-accent-ink underline" @click="reload">重试</button></p>
    <p v-else-if="!items.length" role="status" class="text-xs text-muted">{{ loading ? '正在读取动态…' : '暂无项目动态' }}</p>
    <ProjectActivityList v-else :items="items" compact show-project />
  </section>
</template>
