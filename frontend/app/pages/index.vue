<script setup lang="ts">
import { projectBenchPath } from '~/utils/projectBenchRoutes'

definePageMeta({
  middleware: to => navigateTo({
    path: projectBenchPath,
    query: typeof to.query.floorId === 'string' ? to.query : { ...to.query, view: 'drawing' },
    hash: to.hash,
  }, { replace: true }),
})
</script>

<template><div /></template>
