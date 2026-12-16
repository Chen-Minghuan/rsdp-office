<script setup lang="ts">
import type { OversightProjectDetail } from '~/composables/useDealerOversight'

defineProps<{ project: OversightProjectDetail }>()
const date = (value: string) => value.replace('T', ' ').slice(0, 16)
</script>

<template>
  <div class="grid min-w-0 gap-4 break-all bg-bg p-4 text-sm leading-6">
    <section>
      <h4 class="font-semibold">项目成员 · {{ project.members.length }}</h4>
      <ul v-if="project.members.length" class="mt-2 flex flex-wrap gap-2">
        <li v-for="member in project.members" :key="member.userId" class="border border-line bg-white px-2 py-1">
          {{ member.displayName }} <span class="ml-1 text-xs text-muted">{{ member.factorySales ? '厂家业务员' : member.role === 'LEADER' ? '项目负责人' : '项目协作者' }}</span>
        </li>
      </ul>
      <p v-else class="text-muted">暂无成员</p>
    </section>
    <div v-if="project.business" class="grid gap-4 border-t border-line pt-4 @3xl:grid-cols-2">
      <section class="min-w-0">
        <h4 class="mb-2 font-semibold">客户需求</h4>
        <p class="whitespace-pre-wrap">{{ project.business.customerRequirements || '暂无需求备注' }}</p>
      </section>
      <section class="min-w-0">
        <h4 class="mb-2 font-semibold">楼层方案</h4>
        <ul v-if="project.business.floors.length">
          <li v-for="(floor, index) in project.business.floors" :key="index" class="flex flex-wrap justify-between gap-x-3">
            {{ floor.name }}
            <span :class="floor.confirmedAt ? 'text-green' : 'text-muted'">{{ floor.confirmedAt ? '已确认 · ' + date(floor.confirmedAt) : '暂无确认记录' }}</span>
          </li>
        </ul>
        <p v-else class="text-muted">暂无楼层</p>
      </section>
    </div>
  </div>
</template>
