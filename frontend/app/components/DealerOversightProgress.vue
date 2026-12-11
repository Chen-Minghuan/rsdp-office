<script setup lang="ts">
import type { DealerOverview } from '~/composables/useDealerOversight'

const props = defineProps<{ counts: Pick<DealerOverview, 'projectCount' | 'designingCount' | 'deliveringCount' | 'completedCount'> }>()
const stages = computed(() => [
  { name: '设计中', count: props.counts.designingCount, color: 'bg-accent' },
  { name: '交付中', count: props.counts.deliveringCount, color: 'bg-blue' },
  { name: '已完成', count: props.counts.completedCount, color: 'bg-green' },
])
</script>

<template>
  <div class="grid min-w-0 gap-2">
    <div aria-hidden="true" class="flex h-1.5 bg-line">
      <span v-for="stage in stages" :key="stage.name" :class="stage.color"
        :style="{ width: counts.projectCount ? (100 * stage.count / counts.projectCount) + '%' : '0%' }" />
    </div>
    <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      <span v-for="stage in stages" :key="stage.name" class="flex items-center gap-1.5">
        <span class="size-2" :class="stage.color" />{{ stage.name }} <b class="font-medium text-ink">{{ stage.count }}</b>
      </span>
    </div>
  </div>
</template>
