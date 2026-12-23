<script setup lang="ts">
import type { FloorSpacePlan, SpacePlanNode } from '~/types/spacePlan'
import { uid } from '~/utils/helpers'

const regionPresets = ['办公区', '会议区', '接待区', '后勤区']

const props = defineProps<{
  projectId: string
  floors: Array<{ floorId: string; floorName: string }>
  editable: boolean
  saving: boolean
}>()

const api = useWorkspaceApi()
const auth = useAuth()
const plans = ref<FloorSpacePlan[]>([])
const baseline = new Map<string, string>()
const openFloor = ref<string | null>(null)
const loading = ref(false)
const loaded = ref(false)
const error = ref('')

function setPlans(floors: FloorSpacePlan[]) {
  plans.value = floors
  baseline.clear()
  for (const floor of floors) baseline.set(floor.floorId, JSON.stringify(floor.nodes))
}

watch([() => props.projectId, auth.sessionGeneration], async ([projectId, session], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  loading.value = true
  loaded.value = false
  error.value = ''
  setPlans([])
  try {
    const result = await api.readSpacePlan(projectId)
    if (!active || auth.sessionGeneration.value !== session) return
    if (!Array.isArray(result)) throw new Error('空间规划响应无效')
    setPlans(result)
    loaded.value = true
  } catch (cause) {
    if (active) error.value = cause instanceof Error ? cause.message : '空间规划加载失败'
  } finally {
    if (active) loading.value = false
  }
}, { immediate: true })

function nodesAt(floor: FloorSpacePlan, parentId: string | null) {
  return floor.nodes.filter(node => node.parentId === parentId)
}

function addNode(floor: FloorSpacePlan, kind: SpacePlanNode['kind'], name = '', parentId: string | null = null) {
  const id = uid('plan')
  floor.nodes.push({ id, kind, name, parentId, standardUse: null, canvasSpaceId: null })
  nextTick(() => document.getElementById(id)?.focus())
}

function removeNode(floor: FloorSpacePlan, node: SpacePlanNode) {
  // 解散分区时把房间放回楼层，保留房间 ID、用途和画布关联。
  floor.nodes = floor.nodes.filter(item => item.id !== node.id)
  for (const room of floor.nodes) if (room.parentId === node.id) room.parentId = null
}

function moveNode(floor: FloorSpacePlan, node: SpacePlanNode, direction: -1 | 1) {
  const siblings = nodesAt(floor, node.parentId)
  const neighbor = siblings[siblings.indexOf(node) + direction]
  if (!neighbor) return
  const from = floor.nodes.indexOf(node)
  const to = floor.nodes.indexOf(neighbor)
  floor.nodes[from] = neighbor
  floor.nodes[to] = node
}

function availableSpaces(floor: FloorSpacePlan, node: SpacePlanNode) {
  const used = new Set(floor.nodes.filter(item => item.id !== node.id).map(item => item.canvasSpaceId))
  return floor.canvasSpaces.filter(space => !used.has(space.id))
}

function suggestion(floor: FloorSpacePlan, node: SpacePlanNode) {
  if (node.canvasSpaceId || !node.name.trim()) return
  const matches = floor.canvasSpaces.filter(space => space.name?.trim() === node.name.trim())
  if (matches.length !== 1) return
  const match = matches[0]!
  if (!floor.nodes.some(item => item.canvasSpaceId === match.id)) return match
}

function chooseCanvasSpace(floor: FloorSpacePlan, node: SpacePlanNode, id: string) {
  node.canvasSpaceId = id || null
  const match = floor.canvasSpaces.find(space => space.id === id)
  if (!node.name.trim() && match?.name) node.name = match.name
}

async function saveChanges() {
  if (!props.editable || !loaded.value) return
  const currentIds = new Set(props.floors.map(floor => floor.floorId))
  const changes = plans.value
    .filter(floor => currentIds.has(floor.floorId) && JSON.stringify(floor.nodes) !== baseline.get(floor.floorId))
    .map(floor => ({ floorId: floor.floorId, revision: floor.revision, nodes: floor.nodes.map(node => ({ ...node, name: node.name.trim() })) }))
  if (!changes.length) return
  if (changes.some(floor => floor.nodes.some(node => !node.name))) throw new Error('请填写所有新增分区和房间的名称')
  const session = auth.sessionGeneration.value
  const result = await api.saveSpacePlan(props.projectId, changes)
  if (auth.sessionGeneration.value !== session) throw new Error('登录会话已变更，请重新打开项目编辑')
  if (!Array.isArray(result)) throw new Error('空间规划保存响应无效')
  setPlans(result)
}

defineExpose({ saveChanges })
</script>

<template>
  <section class="space-y-2" aria-label="项目空间规划">
    <h3 class="text-sm font-semibold">空间规划</h3>
    <p v-if="loading" class="text-xs text-muted" role="status">正在读取空间规划…</p>
    <p v-else-if="error" class="text-xs text-red-700" role="alert">{{ error }}</p>
    <template v-else-if="loaded">
      <div v-for="floor in plans.filter(plan => floors.some(item => item.floorId === plan.floorId))" :key="floor.floorId"
        class="rounded-lg border border-line">
        <button type="button" class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
          :aria-expanded="openFloor === floor.floorId" @click="openFloor = openFloor === floor.floorId ? null : floor.floorId">
          <span class="min-w-0 break-words font-semibold">{{ floors.find(item => item.floorId === floor.floorId)?.floorName }}</span>
          <span class="shrink-0 text-xs text-muted">{{ floor.nodes.filter(node => node.kind === 'ROOM').length }} 个房间</span>
        </button>
        <fieldset v-if="openFloor === floor.floorId" :disabled="saving || !editable" class="min-w-0 space-y-3 border-t border-line p-3">
          <div v-if="editable" class="flex flex-wrap gap-2">
            <label class="sr-only" :for="'region-preset-' + floor.floorId">常用功能分区</label>
            <select :id="'region-preset-' + floor.floorId" class="rounded border border-line bg-white p-1.5 text-xs" value=""
              @change="addNode(floor, 'REGION', ($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''">
              <option value="" disabled>选择常用分区</option>
              <option v-for="preset in regionPresets" :key="preset">{{ preset }}</option>
            </select>
            <button type="button" class="rounded border border-line px-2 py-1 text-xs hover:bg-cream" @click="addNode(floor, 'REGION')">新增功能分区</button>
            <button type="button" class="rounded border border-line px-2 py-1 text-xs hover:bg-cream" @click="addNode(floor, 'ROOM')">在楼层新增房间</button>
          </div>
          <p v-if="!floor.nodes.length" class="text-xs text-muted">暂无规划分区或房间。</p>
          <ul v-else class="space-y-2">
            <li v-for="root in nodesAt(floor, null)" :key="root.id" class="rounded border border-line px-2 py-2">
              <ProjectSpacePlanNodeRow :node="root" :floor="floor" :editable="editable" :save-disabled="saving"
                :can-move-up="nodesAt(floor, null)[0]?.id !== root.id" :can-move-down="nodesAt(floor, null).at(-1)?.id !== root.id"
                :spaces="availableSpaces(floor, root)" :suggested-space="suggestion(floor, root)"
                @move="moveNode(floor, root, $event)" @remove="removeNode(floor, root)" @choose-space="chooseCanvasSpace(floor, root, $event)" />
              <template v-if="root.kind === 'REGION'">
                <ul v-if="nodesAt(floor, root.id).length" class="ml-3 mt-2 space-y-2 border-l border-line pl-2">
                  <li v-for="room in nodesAt(floor, root.id)" :key="room.id">
                    <ProjectSpacePlanNodeRow :node="room" :floor="floor" :editable="editable" :save-disabled="saving"
                      :can-move-up="nodesAt(floor, root.id)[0]?.id !== room.id" :can-move-down="nodesAt(floor, root.id).at(-1)?.id !== room.id"
                      :spaces="availableSpaces(floor, room)" :suggested-space="suggestion(floor, room)"
                      @move="moveNode(floor, room, $event)" @remove="removeNode(floor, room)" @choose-space="chooseCanvasSpace(floor, room, $event)" />
                  </li>
                </ul>
                <button v-if="editable" type="button" class="ml-3 mt-2 px-1 py-0.5 text-xs text-accent-ink hover:underline"
                  @click="addNode(floor, 'ROOM', '', root.id)">在分区新增房间</button>
              </template>
            </li>
          </ul>
        </fieldset>
      </div>
    </template>
  </section>
</template>
