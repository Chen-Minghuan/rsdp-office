<script setup lang="ts">
import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

definePageMeta({
  middleware: to => navigateTo(
    typeof to.query.floorId === 'string'
      ? { ...projectOverviewRoute(to.query.floorId), hash: to.hash }
      : { path: projectBenchPath, query: to.query, hash: to.hash },
    { replace: true },
  ),
})
</script>

<template><div /></template>
