<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { projectBenchPath } from '~/utils/projectBenchRoutes'

const route = useRoute()
const { isProjectOverview } = useWorkspaceNavigation()
const auth = useAuth()
const workspace = useWorkspaceStore()
const showProjectActivity = computed(() => route.path === projectBenchPath
  && !auth.isDataEntry.value && (!authEnabled || !!auth.user.value && auth.user.value.role !== 'ADMIN')
  && workspace.projects.length > 0)
const props = defineProps<{ collapsible?: boolean }>()
const mobileOpen = ref(false)
const collapsed = useState('app-sidebar-collapsed', () => false)
const hydrated = ref(false)
const sidebarContentId = useId()
watch(route, () => { mobileOpen.value = false })
watch(() => props.collapsible, value => { collapsed.value = value === true })

const defaultSidebarWidth = 176
const minSidebarWidth = 176
const maxSidebarWidthValue = 320
const sidebarWidthStorageKey = 'rsdp-office:sidebar-width'
const sidebarCollapsedStorageKey = 'rsdp-office:sidebar-collapsed'
const sidebarWidth = ref(defaultSidebarWidth)
const isSidebarResizing = ref(false)
let sidebarResizeStartX = 0
let sidebarResizeStartWidth = defaultSidebarWidth
let activeSidebarResizePointerId: number | null = null

const isAdmin = computed(() => !authEnabled || auth.user.value?.role === 'ADMIN')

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

function constrainSidebarWidthToViewport() {
  sidebarWidth.value = clampSidebarWidth(sidebarWidth.value)
}

function toggleSidebar() {
  collapsed.value = !collapsed.value
}

onMounted(() => {
  const storedWidth = Number(localStorage.getItem(sidebarWidthStorageKey))
  if (Number.isFinite(storedWidth) && storedWidth > 0) sidebarWidth.value = clampSidebarWidth(storedWidth)
  localStorage.removeItem(sidebarCollapsedStorageKey)
  collapsed.value = props.collapsible === true
  hydrated.value = true
  window.addEventListener('resize', constrainSidebarWidthToViewport)
})
watch(sidebarWidth, () => {
  if (!hydrated.value) return
  localStorage.setItem(sidebarWidthStorageKey, String(sidebarWidth.value))
})
onBeforeUnmount(() => {
  stopSidebarResize()
  window.removeEventListener('resize', constrainSidebarWidthToViewport)
})
</script>

<template>
  <aside
    data-testid="app-sidebar"
    class="app-sidebar relative flex-none border-b border-line bg-white md:border-b-0 md:border-r"
    :class="{ 'is-collapsed': collapsible && collapsed, 'is-proposal': collapsible }"
    :style="{ '--sidebar-width': `${sidebarWidth}px` }"
  >
    <button v-if="collapsible && !collapsed" type="button" class="sidebar-collapse-button hidden md:flex" data-testid="sidebar-collapse-toggle" aria-label="收起项目导航" title="收起项目导航" @click="toggleSidebar"><AppIcon name="arrowLeft" size="3" /><span>收起</span></button>
    <button type="button" class="px-4 py-2 text-xs font-semibold text-accent-ink md:hidden" :aria-controls="sidebarContentId" :aria-expanded="mobileOpen" @click="mobileOpen = !mobileOpen">
      {{ auth.isDataEntry.value ? '商品侧栏' : '项目侧栏' }}
    </button>
    <div :id="sidebarContentId" class="sidebar-content max-h-[45dvh] flex-col overflow-y-auto p-3 md:flex md:h-full md:max-h-none" :class="[mobileOpen ? 'flex' : 'hidden', { 'is-collapsed-desktop': collapsible && collapsed }]">
      <ProjectFloorTree v-if="!auth.isDataEntry.value" class="mb-3" />
      <ProjectActivitySidebar v-if="showProjectActivity" />
      <nav class="grid gap-1" aria-label="工作区导航">
        <NuxtLink v-if="auth.isDataEntry.value" to="/products/local" class="flex items-center gap-2 px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100" active-class="font-semibold">
          <AppIcon name="cube" />商品录入
        </NuxtLink>
        <NuxtLink v-if="!isProjectOverview" to="/products/import-records" class="flex items-center gap-2 px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100" exact-active-class="font-semibold">
          <AppIcon name="documentText" />
          导入记录
        </NuxtLink>
        <NuxtLink v-if="auth.user.value?.role === 'ADMIN'" to="/products/admin"
          class="flex items-center gap-2 px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100" active-class="font-semibold">
          <AppIcon name="cube" />商品管理
        </NuxtLink>
        <NuxtLink v-if="authEnabled && auth.user.value?.role === 'ADMIN'" to="/admin/oversight"
          class="flex items-center gap-2 px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100" exact-active-class="font-semibold">
          <AppIcon name="chartPie" />经销区监管
        </NuxtLink>
        <NuxtLink v-if="isAdmin" to="/users" class="flex items-center gap-2 px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100" exact-active-class="font-semibold">
          <AppIcon name="user" />
          经销区管理
        </NuxtLink>
      </nav>
      <div class="mt-auto border-t border-line pt-2">
        <AppUserSession />
      </div>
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
.sidebar-content { scrollbar-width: none; }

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

@media (min-width: 768px) {
  .app-sidebar.is-collapsed {
    width: 0;
    border-right: 0;
    overflow: visible;
  }

  .sidebar-content.is-collapsed-desktop {
    display: none;
  }

  .app-sidebar.is-proposal :deep(.requirements-head) {
    padding-right: 68px;
  }
}

@media (min-width: 768px) {
  .app-sidebar {
    width: var(--sidebar-width, 176px);
  }
}
</style>
