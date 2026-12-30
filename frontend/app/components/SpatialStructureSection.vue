<script setup lang="ts">
import { productSchemeRoute } from '~/utils/projectBenchRoutes'
import { countStructureSpaces, moveSpaceId, NEUTRAL_SPACE_COLOR, sidebarSpacesForFloor, withFloorSpaceOrder } from '~/utils/spaceStructureDraft'
import { authEnabled, useAuth } from '~/composables/useAuth'
import { projectPermissionsFor, projectSettingsAccess } from '~/utils/projectPermissions'
import { zoneSpaceColor } from '~/utils/spatial/spaceCategories'
import type { WorkspaceFloor } from '~/types/workspace'

const workspace = useWorkspaceStore()
const office = useOfficeStore()
const route = useRoute()
const router = useRouter()
const { isCollapsed, togglePanel } = useSidebarPanels()
const structureCollapsed = computed(() => isCollapsed('structure'))
const { floorReady } = useWorkspaceNavigation()
const isCanvasOverview = computed(() => route.name === 'canvas' && office.canvasMode === 'overview')

const query = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const searchOpen = ref(false)
const showSettings = ref(false)
const showMembers = ref(false)
const { user, sessionChangePending } = useAuth()
const canManageMembers = computed(() => {
  const access = projectSettingsAccess(workspace.currentProject, user.value)
  return authEnabled && !sessionChangePending.value && !workspace.currentProject?.auditView
    && (access.canAdd || access.canRemove || access.canGrant)
})
const expandedFloorIds = ref<string[] | null>(null)

const keyword = computed(() => query.value.trim().toLowerCase())
const floors = computed(() => workspace.currentProject?.floors ?? [])
const structure = computed(() => workspace.currentProject && workspace.spaceStructureProjectId === workspace.currentProject.projectId
  ? workspace.spaceStructure : null)
const currentStructureFloor = computed(() => structure.value?.floors.find(floor => floor.floorId === workspace.currentFloorId) || null)
const expandedFloorIdList = computed(() => expandedFloorIds.value ?? (floors.value[0] ? [floors.value[0].floorId] : []))
const fallbackCurrentSpaces = computed(() => {
  if (!floorReady.value) return []
  return office.zones.map(zone => {
    const palette = zoneSpaceColor(zone)
    return { id: zone.id, spaceId: null, name: zone.name, color: palette.fill, strokeColor: palette.stroke, bound: true, pendingManual: false }
  })
})
const totalSpaceCount = computed(() => structure.value ? countStructureSpaces(structure.value) : fallbackCurrentSpaces.value.length)
const hasMatchingSpaces = computed(() => floors.value.some(floor => spacesFor(floor).length > 0))
const drawSpaceId = computed(() => typeof route.query.drawSpaceId === 'string' ? route.query.drawSpaceId : '')
const activeSpaceId = computed(() => {
  if (isCanvasOverview.value) return drawSpaceId.value ? `planned:${drawSpaceId.value}` : office.activeZoneId
  return office.designZoneId
})

const workspaceApi = useWorkspaceApi()
const notify = useNotify()
const reorderSaving = ref(false)
const canEditProject = computed(() => !workspace.currentProject?.auditView && (!authEnabled || user.value?.role === 'DEALER'
  || projectPermissionsFor(workspace.currentProject, user.value?.userId).includes('EDIT')))
const canDragSpaces = computed(() => canEditProject.value && !keyword.value && !!structure.value && !reorderSaving.value)

interface PointerSpaceSession {
  pointerId: number
  floorId: string
  spaceId: string
  startX: number
  startY: number
  active: boolean
}

const pointerSession = ref<PointerSpaceSession | null>(null)
const dropTarget = ref<{ spaceId: string, placement: 'before' | 'after' } | null>(null)
let suppressClick = false
let suppressClickTimer: ReturnType<typeof setTimeout> | undefined

function onSpacePointerDown(event: PointerEvent, space: { spaceId: string | null }, floorId: string) {
  if (event.button !== 0 || !canDragSpaces.value || !space.spaceId || reorderSaving.value) return
  pointerSession.value = { pointerId: event.pointerId, floorId, spaceId: space.spaceId, startX: event.clientX, startY: event.clientY, active: false }
  dropTarget.value = null
  window.addEventListener('pointermove', onWindowPointerMove, { passive: false })
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerCancel)
}

function stopPointerTracking() {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerCancel)
}

function updateDropTarget(clientX: number, clientY: number, floorId: string) {
  const element = document.elementFromPoint(clientX, clientY) as HTMLElement | null
  const row = element?.closest<HTMLElement>('[data-order-floor-id]')
  if (!row || row.dataset.orderFloorId !== floorId || !row.dataset.orderSpaceId) {
    dropTarget.value = null
    return
  }
  const rect = row.getBoundingClientRect()
  dropTarget.value = {
    spaceId: row.dataset.orderSpaceId,
    placement: clientY < rect.top + rect.height / 2 ? 'before' : 'after',
  }
}

function onWindowPointerMove(event: PointerEvent) {
  const session = pointerSession.value
  if (!session || event.pointerId !== session.pointerId) return
  if (!session.active) {
    if (Math.hypot(event.clientX - session.startX, event.clientY - session.startY) < 5) return
    session.active = true
  }
  event.preventDefault()
  updateDropTarget(event.clientX, event.clientY, session.floorId)
}

function onWindowPointerUp(event: PointerEvent) {
  finishPointerDrag(event, false)
}

function onWindowPointerCancel(event: PointerEvent) {
  finishPointerDrag(event, true)
}

function finishPointerDrag(event: PointerEvent, cancelled: boolean) {
  const session = pointerSession.value
  if (!session || event.pointerId !== session.pointerId) return
  const target = dropTarget.value
  stopPointerTracking()
  pointerSession.value = null
  dropTarget.value = null
  if (cancelled || !session.active) return

  // 拖拽结束后浏览器仍可能派发一次 click，只吞掉这一次。
  suppressClick = true
  if (suppressClickTimer) clearTimeout(suppressClickTimer)
  suppressClickTimer = setTimeout(() => { suppressClick = false }, 50)
  if (!target || target.spaceId === session.spaceId || !structure.value) return

  const floor = structure.value.floors.find(item => item.floorId === session.floorId)
  if (!floor) return
  const ids = sidebarSpacesForFloor(floor, office.zones)
    .map(item => item.spaceId)
    .filter((id): id is string => Boolean(id))
  const nextIds = moveSpaceId(ids, session.spaceId, target.spaceId, target.placement)
  if (nextIds.join('|') !== ids.join('|')) void commitFloorOrder(session.floorId, nextIds)
}

async function commitFloorOrder(floorId: string, nextIds: string[]) {
  const projectId = workspace.currentProject?.projectId
  const previous = workspace.spaceStructure
  if (!projectId || workspace.spaceStructureProjectId !== projectId || !previous || reorderSaving.value) return
  reorderSaving.value = true
  const optimistic = withFloorSpaceOrder(previous, floorId, nextIds)
  workspace.spaceStructure = optimistic
  try {
    const saved = await workspaceApi.reorderSpaceFloor(projectId, floorId, previous.revision ?? 0, nextIds)
    if (workspace.currentProjectId === projectId && workspace.spaceStructureProjectId === projectId && workspace.spaceStructure === optimistic) {
      workspace.spaceStructure = saved
    }
  } catch (cause) {
    if (workspace.currentProjectId !== projectId) return
    if (workspace.spaceStructureProjectId === projectId && workspace.spaceStructure === optimistic) {
      workspace.spaceStructure = previous
    }
    const detail = cause as { data?: { message?: string } } | null
    const message = detail?.data?.message || (cause instanceof Error ? cause.message : '空间排序保存失败，请重试')
    notify.notify({ type: 'error', scopeId: 'space-structure-order', message })
    void workspace.loadSpaceStructure(projectId, true)
  } finally {
    reorderSaving.value = false
  }
}

function onRowClick(space: { id: string, spaceId: string | null, bound: boolean }, floorId: string) {
  if (suppressClick) {
    suppressClick = false
    if (suppressClickTimer) clearTimeout(suppressClickTimer)
    return
  }
  void selectSpace(space, floorId)
}

function isDraggingRow(space: { spaceId: string | null }, floorId: string) {
  const session = pointerSession.value
  return Boolean(session?.active && session.floorId === floorId && session.spaceId === space.spaceId)
}

function isDropTarget(space: { spaceId: string | null }, placement: 'before' | 'after') {
  return Boolean(pointerSession.value?.active && dropTarget.value?.placement === placement
    && dropTarget.value.spaceId === space.spaceId)
}

onBeforeUnmount(() => {
  stopPointerTracking()
  if (suppressClickTimer) clearTimeout(suppressClickTimer)
})

function floorSpaces(floor: WorkspaceFloor) {
  if (structure.value) {
    const structureFloor = structure.value.floors.find(item => item.floorId === floor.floorId)
    return sidebarSpacesForFloor(structureFloor, office.zones)
  }
  return floor.floorId === workspace.currentFloorId ? fallbackCurrentSpaces.value : []
}

function spacesFor(floor: WorkspaceFloor) {
  const items = floorSpaces(floor)
  return keyword.value ? items.filter(space => space.name.toLowerCase().includes(keyword.value)) : items
}

function isExpanded(floorId: string) {
  if (keyword.value) return spacesFor({ floorId } as WorkspaceFloor).length > 0
  return expandedFloorIdList.value.includes(floorId)
}

function onFloorClick(floor: WorkspaceFloor) {
  const current = expandedFloorIdList.value
  expandedFloorIds.value = current.includes(floor.floorId)
    ? current.filter(id => id !== floor.floorId)
    : [...current, floor.floorId]
}

watch(() => workspace.currentProject?.projectId, () => { expandedFloorIds.value = null })
watch(floors, list => {
  if (expandedFloorIds.value) {
    expandedFloorIds.value = expandedFloorIds.value.filter(id => list.some(floor => floor.floorId === id))
  }
})

function loadStructure(force = false) {
  const project = workspace.currentProject
  if (!project) return
  void workspace.loadSpaceStructure(project.projectId, force)
}

onMounted(() => loadStructure())
watch(() => workspace.currentProject?.projectId, () => loadStructure())
watch(() => (workspace.currentProject?.floors ?? []).map(floor => `${floor.floorId}:${floor.floorName}`).join('|'), (next, previous) => {
  if (next && next !== previous) loadStructure(true)
})
watch(() => [office.canvasRevision, office.syncState] as const, ([revision, syncState], previous) => {
  if (!previous || syncState !== 'saved') return
  if (previous[0] !== revision || previous[1] === 'saving') loadStructure(true)
})

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    void nextTick(() => searchInput.value?.focus())
  } else {
    query.value = ''
  }
}

async function selectSpace(space: { id: string, spaceId: string | null, bound: boolean }, floorId: string) {
  if (workspace.switching) return
  if (workspace.currentFloorId !== floorId || office.workspaceId !== floorId) {
    await workspace.activateFloor(floorId)
  }
  if (!space.bound) {
    if (!space.spaceId) return
    await router.push({ path: '/canvas', query: { floorId, drawSpaceId: space.spaceId } })
    return
  }
  if (isCanvasOverview.value) {
    office.setActiveZone(space.id)
    return
  }
  if (!office.enterDesign(space.id)) return
  const target = productSchemeRoute(workspace.currentFloorId, space.id, route.query)
  if (route.name !== 'canvas') await router.push(target)
  else if (route.query.view !== 'products') await router.replace(target)
}
</script>

<template>
  <section class="spatial-section flex min-h-0 min-w-0 flex-col" data-testid="spatial-structure-tree" aria-label="空间结构树">
    <div class="bar flex flex-none items-center justify-between">
      <h2 class="bar-title">空间结构树</h2>
      <span class="bar-icons">
        <button type="button" class="bar-icon-btn" :class="{ active: searchOpen }" aria-label="搜索空间" :title="searchOpen ? '关闭空间搜索' : '搜索空间'" :aria-expanded="searchOpen" @click="toggleSearch">
          <svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5.2" /><line x1="12.5" y1="12.5" x2="17" y2="17" /></svg>
        </button>
        <button v-if="canManageMembers" type="button" class="bar-icon-btn" aria-label="管理项目成员"
          title="管理项目成员" @click="showMembers = true"><AppIcon name="user" size="4" /></button>
        <button type="button" class="bar-icon-btn" aria-label="编辑项目设置" title="编辑项目与楼层" @click="showSettings = true">
          <svg viewBox="0 0 20 20"><path d="M13.8 3.2l3 3L7.5 15.5l-4 1 1-4L13.8 3.2z" /><line x1="12" y1="5" x2="15" y2="8" /></svg>
        </button>
        <SidebarPanelToggle :collapsed="structureCollapsed" label="空间结构树" :has-actions="true" @toggle="togglePanel('structure')" />
      </span>
    </div>
    <label v-if="searchOpen" class="space-search flex flex-none items-center">
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.2" /><line x1="12.5" y1="12.5" x2="17" y2="17" /></svg>
      <input ref="searchInput" v-model="query" type="search" class="min-w-0 flex-1 bg-transparent text-xs outline-none" aria-label="搜索空间" placeholder="搜索" :disabled="!workspace.currentProject">
    </label>
    <div class="summary flex flex-none">全部空间<small>（{{ totalSpaceCount }} 个空间）</small></div>
    <div class="tree-body min-h-0 flex-1 overflow-y-auto">
      <p v-if="!workspace.currentProject" class="tree-empty">当前账号暂无可访问项目</p>
      <div v-else class="tree">
        <div class="floors">
          <div v-for="floor in floors" :key="floor.floorId" class="floor-node">
            <button
              type="button"
              class="floor-line"
              :data-floor-id="floor.floorId"
              :aria-expanded="isExpanded(floor.floorId)"
              :aria-current="floor.floorId === workspace.currentFloorId ? 'page' : undefined"
              :title="floor.floorId === workspace.currentFloorId ? '点击折叠或展开空间' : '点击切换楼层'"
              @click="onFloorClick(floor)"
            >
              <span class="truncate">{{ floor.floorName }}</span>
            </button>
            <div v-if="isExpanded(floor.floorId)" class="children" data-testid="design-space-switcher">
              <button
                v-for="space in spacesFor(floor)"
                :key="space.id"
                type="button"
                class="row"
                :class="{ active: space.id === activeSpaceId, 'pending-manual': space.pendingManual,
                  'can-drag': canDragSpaces, 'dragging-row': isDraggingRow(space, floor.floorId),
                  'drop-before': isDropTarget(space, 'before'), 'drop-after': isDropTarget(space, 'after') }"
                :data-space-id="space.id"
                :data-review-space-id="space.id"
                :data-order-floor-id="floor.floorId"
                :data-order-space-id="space.spaceId || ''"
                :aria-label="`选择空间 ${space.name}`"
                :aria-current="space.id === activeSpaceId ? 'page' : undefined"
                @pointerdown="onSpacePointerDown($event, space, floor.floorId)"
                @click="onRowClick(space, floor.floorId)"
              >
                <span class="truncate">{{ space.name }}</span>
                <SpaceColorSwatch class="row-swatch" :color="space.color" :stroke-color="space.strokeColor" />
              </button>
              <p v-if="!spacesFor(floor).length" class="tree-empty tree-empty-inline">{{ keyword ? '没有匹配的空间' : '当前楼层暂无空间' }}</p>
            </div>
          </div>
        </div>
        <p v-if="keyword && !hasMatchingSpaces" class="tree-empty">没有匹配的空间</p>
      </div>
    </div>
    <ProjectSettingsDialog v-if="showSettings" @close="showSettings = false" />
    <ProjectMembersDialog v-if="showMembers && canManageMembers" @close="showMembers = false" />
  </section>
</template>

<style scoped>
.spatial-section { background: #f9f6f6; }
.spatial-section.is-collapsed > :not(.bar) { display: none; }
.spatial-section.is-collapsed .bar-icon-btn { display: none; }
.bar { height: 36px; padding: 0 12px 0 15px; background: #7733a2; }
.bar-title { color: #fff; font-size: 19px; font-weight: 700; letter-spacing: .6px; line-height: 1; }
.bar-icons { display: flex; align-items: center; gap: 9px; }
.bar-icon-btn { display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; background: transparent; color: #fff; cursor: pointer; }
.bar-icon-btn:disabled { opacity: .45; cursor: not-allowed; }
.bar-icon-btn svg { width: 17px; height: 17px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.bar-icon-btn.active { background: rgba(255, 255, 255, .18); border-radius: 4px !important; }
.space-search { margin: 6px 12px 4px; height: 28px; gap: 6px; padding: 0 9px; background: #fff; border: 1px solid #e5e2e2; border-radius: 5px !important; }
.space-search > svg { width: 13px; height: 13px; flex: none; stroke: #8d8a8a; fill: none; stroke-width: 1.8; stroke-linecap: round; }
.space-search input { font-size: 12px; color: #232327; }
.space-search input::placeholder { color: #8d8a8a; }
.summary { padding: 2px 14px 1px 15px; font-size: 13.5px; font-weight: 700; color: #1c1c20; }
.summary small { margin-left: 4px; font-weight: 400; font-size: 12px; color: #6f6c6c; }
.tree-body { scrollbar-width: thin; scrollbar-color: #d8d5d5 transparent; }
.tree { padding: 4px 8px 8px 16px; }
.floors { position: relative; padding-left: 12px; }
.floor-node { position: relative; }
.floor-line { position: relative; display: flex; align-items: center; gap: 4px; width: 100%; height: 24px; padding: 0 6px; border: 0; background: transparent; font-size: 15.5px; font-weight: 700; color: #7b33a6; text-align: left; cursor: pointer; }
.children { position: relative; margin-left: 9px; padding-left: 13px; }
.children::before { content: ''; position: absolute; left: 0; top: 0; bottom: 10px; width: 1px; background: #e2dfdf; }
.row { position: relative; display: flex; align-items: center; gap: 6px; width: 100%; height: 23px; padding: 0 6px; border: 0; background: transparent; font-size: 13.5px; color: #232327; text-align: left; cursor: pointer; }
.row.can-drag { cursor: grab; user-select: none; }
.row.dragging-row { opacity: .55; cursor: grabbing; }
.row.drop-before { box-shadow: inset 0 2px 0 #7b33a2; }
.row.drop-after { box-shadow: inset 0 -2px 0 #7b33a2; }
.row-swatch { margin-left: auto; }
.floor-line > span, .row > span:not(.space-dot) { min-width: 0; }
.row::before { content: ''; position: absolute; left: -13px; top: 50%; width: 9px; height: 1px; background: #e2dfdf; }
.row.pending-manual > span.truncate { color: #b3b0b3; }
.row:hover { background: #efeaea; }
.row.active { background: #e9e2ef; color: #5b2a80; font-weight: 600; }
.row.pending-manual.active > span.truncate { color: #5b2a80; }
.tree-empty { padding: 8px 6px; font-size: 12px; color: #8d8a8a; }
.tree-empty-inline { padding: 4px 6px; }
</style>
