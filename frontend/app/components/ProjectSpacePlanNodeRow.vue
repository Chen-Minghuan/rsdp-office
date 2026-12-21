<script setup lang="ts">
import type { FloorSpacePlan, SpacePlanNode } from '~/types/spacePlan'
import { ZONE_TYPES } from '~/utils/sample'

const props = defineProps<{
  node: SpacePlanNode
  floor: FloorSpacePlan
  editable: boolean
  saveDisabled: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  spaces: FloorSpacePlan['canvasSpaces']
  suggestedSpace?: FloorSpacePlan['canvasSpaces'][number]
}>()

const emit = defineEmits<{ move: [direction: -1 | 1]; remove: []; 'choose-space': [id: string] }>()
const regions = computed(() => props.floor.nodes.filter(item => item.kind === 'REGION'))
const missingLink = computed(() => !!props.node.canvasSpaceId && !props.spaces.some(space => space.id === props.node.canvasSpaceId))
</script>

<template>
  <div class="grid min-w-0 gap-2">
    <div class="flex flex-wrap items-center gap-1.5">
      <label :for="node.id" class="shrink-0 text-xs text-muted">{{ node.kind === 'REGION' ? '功能分区' : '房间' }}</label>
      <input :id="node.id" v-model="node.name" maxlength="120" :disabled="saveDisabled || !editable"
        class="min-w-0 flex-1 rounded border border-line px-2 py-1 text-sm disabled:bg-cream"
        :placeholder="node.kind === 'REGION' ? '自定义分区名称' : '自定义房间名称'">
      <div v-if="editable" class="flex shrink-0 gap-1">
        <button type="button" class="px-1 text-muted disabled:opacity-30" aria-label="上移" title="上移" :disabled="!canMoveUp" @click="emit('move', -1)">↑</button>
        <button type="button" class="px-1 text-muted disabled:opacity-30" aria-label="下移" title="下移" :disabled="!canMoveDown" @click="emit('move', 1)">↓</button>
        <button type="button" class="px-1 text-xs text-red-700 hover:underline"
          :title="node.kind === 'REGION' ? '删除分区，其中房间移到楼层下' : '删除规划房间'"
          @click="emit('remove')">删除</button>
      </div>
    </div>
    <div v-if="node.kind === 'ROOM'" class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
      <label class="flex items-center gap-1">标准用途
        <select v-model="node.standardUse" class="max-w-full rounded border border-line bg-white p-1">
          <option :value="null">未指定</option>
          <option v-for="[value, label] in ZONE_TYPES" :key="value" :value="value">{{ label }}</option>
        </select>
      </label>
      <label v-if="regions.length" class="flex items-center gap-1">归属
        <select v-model="node.parentId" class="max-w-32 rounded border border-line bg-white p-1">
          <option :value="null">当前楼层</option>
          <option v-for="region in regions" :key="region.id" :value="region.id">{{ region.name || '未命名分区' }}</option>
        </select>
      </label>
      <label v-if="spaces.length || node.canvasSpaceId" class="flex items-center gap-1">画布空间
        <select :value="node.canvasSpaceId || ''" class="max-w-36 rounded border border-line bg-white p-1"
          @change="emit('choose-space', ($event.target as HTMLSelectElement).value)">
          <option value="">未关联</option>
          <option v-if="missingLink" :value="node.canvasSpaceId">原关联空间已不存在</option>
          <option v-for="space in spaces" :key="space.id" :value="space.id">{{ space.name || '未命名空间' }}</option>
        </select>
      </label>
      <button v-if="editable && suggestedSpace" type="button" class="text-accent-ink hover:underline" @click="emit('choose-space', suggestedSpace.id)">
        关联同名空间
      </button>
    </div>
  </div>
</template>
