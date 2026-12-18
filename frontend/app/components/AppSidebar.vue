<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { projectBenchPath } from '~/utils/projectBenchRoutes'

const route = useRoute()
const auth = useAuth()
const workspace = useWorkspaceStore()
const showProjectActivity = computed(() => route.path === projectBenchPath
  && !auth.isDataEntry.value && (!authEnabled || !!auth.user.value && auth.user.value.role !== 'ADMIN')
  && workspace.projects.length > 0)
const { isProjectBench, isProjectOverview, isProjectDrawing } = useWorkspaceNavigation()
const isProjectList = computed(() => isProjectBench.value && !isProjectOverview.value && !isProjectDrawing.value)
const props = defineProps<{ collapsible?: boolean }>()
const isCanvasPage = computed(() => route.name === 'canvas' || route.path.replace(/\/$/, '') === '/canvas')
const mobileOpen = ref(false)
const collapsed = useState('app-sidebar-collapsed', () => false)
const hydrated = ref(false)
const sidebarContentId = useId()
watch(route, () => { mobileOpen.value = false })
watch(() => props.collapsible, value => { collapsed.value = value === true })

const defaultSidebarWidth = 340
const minSidebarWidth = 240
const maxSidebarWidthValue = 400
const sidebarWidthStorageKey = 'rsdp-office:sidebar-width'
const sidebarCollapsedStorageKey = 'rsdp-office:sidebar-collapsed'
const sidebarTreeShareStorageKey = 'rsdp-office:sidebar-tree-share'
const sidebarPanelsStorageKey = 'rsdp-office:sidebar-collapsed-panels'
const sidebarWidth = ref(defaultSidebarWidth)
const sidebarPanelsHydrated = ref(false)
const { collapsedPanels, isCollapsed } = useSidebarPanels()
const isSidebarResizing = ref(false)
let sidebarResizeStartX = 0
let sidebarResizeStartWidth = defaultSidebarWidth
let activeSidebarResizePointerId: number | null = null

const isAdmin = computed(() => !authEnabled || auth.user.value?.role === 'ADMIN')

const splitRoot = ref<HTMLElement | null>(null)
const treeShare = ref(0.5)
const isSplitResizing = ref(false)
let activeSplitPointerId: number | null = null

function maxSidebarWidth() {
  return maxSidebarWidthValue
}

function clampSidebarWidth(width: number) {
  return Math.min(maxSidebarWidth(), Math.max(minSidebarWidth, width))
}

function stopSidebarResize() {
  isSidebarResizing.value = false
  activeSidebarResizePointerId = null
  document.body.style.userSelect = ''
  window.removeEventListener('pointermove', resizeSidebar)
  window.removeEventListener('pointerup', endSidebarResize)
  window.removeEventListener('pointercancel', endSidebarResize)
}

function startSidebarResize(event: PointerEvent) {
  if (event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  activeSidebarResizePointerId = event.pointerId
  sidebarResizeStartX = event.clientX
  sidebarResizeStartWidth = sidebarWidth.value
  isSidebarResizing.value = true
  document.body.style.userSelect = 'none'
  handle.setPointerCapture(event.pointerId)
  window.addEventListener('pointermove', resizeSidebar)
  window.addEventListener('pointerup', endSidebarResize)
  window.addEventListener('pointercancel', endSidebarResize)
  event.preventDefault()
}

function resizeSidebar(event: PointerEvent) {
  if (!isSidebarResizing.value || event.pointerId !== activeSidebarResizePointerId) return
  sidebarWidth.value = clampSidebarWidth(sidebarResizeStartWidth + event.clientX - sidebarResizeStartX)
}

function endSidebarResize(event: PointerEvent) {
  if (event.pointerId !== activeSidebarResizePointerId) return
  stopSidebarResize()
}

function stopSplitResize() {
  isSplitResizing.value = false
  activeSplitPointerId = null
  document.body.style.userSelect = ''
  window.removeEventListener('pointermove', resizeSplit)
  window.removeEventListener('pointerup', endSplitResize)
  window.removeEventListener('pointercancel', endSplitResize)
}

function startSplitResize(event: PointerEvent) {
  if (event.button !== 0 || !splitRoot.value) return
  const handle = event.currentTarget as HTMLElement
  activeSplitPointerId = event.pointerId
  isSplitResizing.value = true
  document.body.style.userSelect = 'none'
  handle.setPointerCapture(event.pointerId)
  window.addEventListener('pointermove', resizeSplit)
  window.addEventListener('pointerup', endSplitResize)
  window.addEventListener('pointercancel', endSplitResize)
  event.preventDefault()
}

function resizeSplit(event: PointerEvent) {
  if (!isSplitResizing.value || event.pointerId !== activeSplitPointerId || !splitRoot.value) return
  const rect = splitRoot.value.getBoundingClientRect()
  if (rect.height <= 0) return
  const share = (event.clientY - rect.top) / rect.height
  treeShare.value = Math.min(0.75, Math.max(0.25, share))
}

function endSplitResize(event: PointerEvent) {
  if (event.pointerId !== activeSplitPointerId) return
  stopSplitResize()
}

function constrainSidebarWidthToViewport() {
  sidebarWidth.value = clampSidebarWidth(sidebarWidth.value)
}

function toggleSidebar() {
  collapsed.value = !collapsed.value
}

onMounted(() => {
  const storedWidth = Number(localStorage.getItem(sidebarWidthStorageKey))
  if (Number.isFinite(storedWidth) && storedWidth > 0) sidebarWidth.value = clampSidebarWidth(storedWidth)
  const storedShare = Number(localStorage.getItem(sidebarTreeShareStorageKey))
  if (Number.isFinite(storedShare) && storedShare >= 0.25 && storedShare <= 0.75) treeShare.value = storedShare
  try {
    const storedPanels = JSON.parse(localStorage.getItem(sidebarPanelsStorageKey) || 'null')
    if (storedPanels && typeof storedPanels === 'object') {
      collapsedPanels.value = {
        structure: storedPanels.structure === true,
        references: storedPanels.references === true,
        requirements: storedPanels.requirements === true,
      }
    }
  } catch {}
  sidebarPanelsHydrated.value = true
  localStorage.removeItem(sidebarCollapsedStorageKey)
  collapsed.value = props.collapsible === true
  hydrated.value = true
  window.addEventListener('resize', constrainSidebarWidthToViewport)
})
watch(collapsedPanels, value => {
  if (!sidebarPanelsHydrated.value) return
  localStorage.setItem(sidebarPanelsStorageKey, JSON.stringify(value))
}, { deep: true })
watch(sidebarWidth, () => {
  if (!hydrated.value) return
  localStorage.setItem(sidebarWidthStorageKey, String(sidebarWidth.value))
})
watch(treeShare, share => {
  if (!hydrated.value) return
  localStorage.setItem(sidebarTreeShareStorageKey, String(share))
})
onBeforeUnmount(() => {
  stopSidebarResize()
  stopSplitResize()
  window.removeEventListener('resize', constrainSidebarWidthToViewport)
})
</script>

<template>
  <aside
    data-testid="app-sidebar"
    class="app-sidebar relative flex-none border-b border-line md:border-b-0 md:border-r"
    :class="{ 'is-collapsed': collapsible && collapsed, 'is-proposal': collapsible }"
    :style="{ '--sidebar-width': `${sidebarWidth}px` }"
  >
    <button v-if="collapsible && !collapsed" type="button" class="sidebar-collapse-button hidden md:flex" data-testid="sidebar-collapse-toggle" aria-label="收起项目导航" title="收起项目导航" @click="toggleSidebar"><AppIcon name="arrowLeft" size="3" /><span>收起</span></button>
    <button type="button" class="px-4 py-2 text-xs font-semibold text-accent-ink md:hidden" :aria-controls="sidebarContentId" :aria-expanded="mobileOpen" @click="mobileOpen = !mobileOpen">
      {{ auth.isDataEntry.value ? '商品侧栏' : '项目侧栏' }}
    </button>
    <div :id="sidebarContentId" class="sidebar-content max-h-[45dvh] flex-col overflow-y-auto md:flex md:h-full md:max-h-none" :class="[mobileOpen ? 'flex' : 'hidden', { 'is-collapsed-desktop': collapsible && collapsed }]">
      <template v-if="auth.isDataEntry.value">
        <nav class="grid gap-1 p-3" aria-label="工作区导航">
          <NuxtLink to="/products/local" class="flex items-center gap-2 px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100" active-class="font-semibold">
            <AppIcon name="cube" />商品录入
          </NuxtLink>
        </nav>
      </template>
      <template v-else>
        <div v-if="workspace.currentProject" class="sidebar-head flex flex-none items-center justify-between gap-2">
          <strong class="min-w-0 truncate text-[15px] font-bold text-[#1a1a1e]" :title="workspace.currentProject.projectName">{{ workspace.currentProject.projectName }}</strong>
          <NuxtLink v-if="!isProjectList" :to="projectBenchPath" class="sidebar-back-btn flex-none">返回项目列表</NuxtLink>
        </div>
        <nav v-if="isAdmin" class="sidebar-admin-nav flex flex-none flex-wrap items-center" aria-label="工作区导航">
          <NuxtLink to="/products/admin" exact-active-class="font-semibold"><AppIcon name="cube" size="3.5" />商品管理</NuxtLink>
          <NuxtLink to="/admin/oversight" exact-active-class="font-semibold"><AppIcon name="chartPie" size="3.5" />经销区监管</NuxtLink>
          <NuxtLink to="/users" exact-active-class="font-semibold"><AppIcon name="user" size="3.5" />经销区管理</NuxtLink>
        </nav>
        <div
          ref="splitRoot"
          class="sidebar-split flex min-h-0 flex-1 flex-col"
          :class="{ 'has-collapsed-panel': isCollapsed('structure') || isCollapsed('requirements') }"
          :style="{ '--tree-share': treeShare, '--req-share': 1 - treeShare }"
        >
          <SpatialStructureSection class="split-pane split-pane-tree" :class="{ 'split-pane-third': isCanvasPage, 'is-collapsed': isCollapsed('structure') }" />
          <template v-if="isCanvasPage">
            <FloorReferencesSection class="split-pane split-pane-third split-pane-ref" :class="{ 'is-collapsed': isCollapsed('references') }" />
            <ProjectRequirementsSection class="split-pane split-pane-third" :class="{ 'is-collapsed': isCollapsed('requirements') }" />
          </template>
          <template v-else>
            <div
              v-if="!isCollapsed('structure') && !isCollapsed('requirements')"
              role="separator"
              aria-orientation="horizontal"
              aria-label="调整空间结构树与项目需求高度"
              title="拖拽调整上下区域高度"
              data-testid="sidebar-split-handle"
              class="split-handle flex-none"
              :class="{ 'is-dragging': isSplitResizing }"
              @pointerdown="startSplitResize"
              @lostpointercapture="endSplitResize"
            ></div>
            <ProjectRequirementsSection class="split-pane split-pane-req" :class="{ 'is-collapsed': isCollapsed('requirements') }" />
          </template>
        </div>
        <ProjectActivitySidebar v-if="showProjectActivity" class="sidebar-activity flex-none" />
      </template>
    </div>
    <div
      v-if="!collapsible || !collapsed"
      data-testid="sidebar-resize-handle"
      role="separator"
      aria-label="调整侧边栏宽度"
      aria-orientation="vertical"
      class="sidebar-resize-handle hidden md:block"
      :class="{ 'is-resizing': isSidebarResizing }"
      @pointerdown="startSidebarResize"
      @lostpointercapture="endSidebarResize"
    ></div>
  </aside>
</template>

<style scoped>
.app-sidebar { background: #f9f6f6; }
.sidebar-content { scrollbar-width: none; }
.sidebar-head { padding: 10px 14px 8px 16px; }
.sidebar-back-btn { position: relative; top: -5px; right: -6px; padding: 3px 7px; border: 1px solid #d9d5d5; border-radius: 4px !important; background: transparent; font-size: 11px; line-height: 1.2; color: #6f6c6c; }
.sidebar-back-btn:hover { border-color: #b9b4b4; color: #4d4852; }

.split-pane { min-height: 0; overflow: hidden; flex-basis: 0; transition: flex-basis 180ms ease, flex-grow 180ms ease; }
.split-pane-tree { flex-grow: var(--tree-share, 0.5); border-bottom: 1px solid #e8e5e5; }
.split-pane-req { flex-grow: var(--req-share, 0.5); }
.split-pane-third { flex: 1 1 0; }
.split-pane-ref { border-bottom: 1px solid #e8e5e5; }
.split-pane.is-collapsed { flex: 0 0 36px !important; }
.split-pane-req.is-collapsed { flex: 0 0 34px !important; }
.sidebar-split.has-collapsed-panel .split-pane:not(.is-collapsed) { flex-grow: 1; }

.split-handle { position: relative; height: 7px; cursor: row-resize; touch-action: none; }
.split-handle::before { position: absolute; top: 50%; right: 0; left: 0; height: 1px; content: ''; background: #e8e5e5; transform: translateY(-50%); transition: background-color 150ms ease; }
.split-handle:hover::before,
.split-handle.is-dragging::before { background: var(--color-accent); }

.sidebar-admin-nav { gap: 4px 12px; padding: 6px 14px; border-bottom: 1px solid #e8e5e5; }
.sidebar-admin-nav a { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; color: #5b2a80; }
.sidebar-admin-nav a:hover { text-decoration: underline; }
.sidebar-activity { border-bottom: 1px solid #e8e5e5; }

.sidebar-resize-handle {
  position: absolute;
  z-index: 20;
  top: 0;
  right: 0;
  bottom: 0;
  width: 10px;
  cursor: ew-resize;
  touch-action: none;
}

.sidebar-resize-handle::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  content: '';
  background: transparent;
  transform: translateX(-50%);
  transition: background-color 150ms ease;
}

.sidebar-resize-handle:hover::before,
.sidebar-resize-handle.is-resizing::before {
  background: var(--color-accent);
}

.sidebar-collapse-button {
  position: absolute;
  z-index: 21;
  top: 8px;
  right: 12px;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 7px;
  border: 1px solid var(--color-accent-line);
  border-radius: 6px !important;
  background: #fff;
  color: var(--color-accent-ink);
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}

@media (max-width: 767.98px) {
  .sidebar-split { flex: none; }
  .split-pane { flex: none; height: 40dvh; max-height: 340px; }
  .split-pane-tree { border-bottom: 1px solid #e8e5e5; }
  .split-handle { display: none; }
}

@media (min-width: 768px) {
  .app-sidebar.is-collapsed {
    width: 0;
    border-right: 0;
    overflow: visible;
  }

  .sidebar-content.is-collapsed-desktop {
    display: none;
  }

  .app-sidebar.is-proposal .sidebar-head { padding-right: 76px; }
}

@media (min-width: 768px) {
  .app-sidebar {
    width: var(--sidebar-width, 340px);
  }
}
</style>
