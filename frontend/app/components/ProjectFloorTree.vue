<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { projectSettingsAccess } from '~/utils/projectPermissions'
import { productSchemeRoute, projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

withDefaults(defineProps<{ compact?: boolean; requirements?: boolean }>(), { compact: false, requirements: true })
const workspace = useWorkspaceStore()
const office = useOfficeStore()
const { canCreateProject, user } = useAuth()
const route = useRoute()
const router = useRouter()
const { isProjectWorkflow, isProjectOverview, floorReady } = useWorkspaceNavigation()
const isCanvasOverview = computed(() => route.name === 'canvas' && office.canvasMode === 'overview')
const isProductCanvas = computed(() => route.name === 'product-canvas' || route.path.replace(/\/$/, '') === '/product-canvas')
const hideOverviewActions = isProjectOverview
const showCreate = ref(false)
const showProjectList = ref(false)
const showSettings = ref(false)
const showRequirements = ref(false)
const addingFloor = ref(false)
const floorName = ref('')
const actionError = ref('')
const savingFloor = ref(false)
const editingKey = ref('')
const editingName = ref('')
const editingOriginal = ref('')
const editingProjectId = ref('')
const editingFloorId = ref('')
const savingEdit = ref(false)
const nameInput = ref<HTMLInputElement | HTMLInputElement[] | null>(null)
const projectListId = 'project-list-popover'
const projectListRoot = ref<HTMLElement | null>(null)
const visibleProjects = computed(() => workspace.currentProject ? [workspace.currentProject] : [])
const access = computed(() => projectSettingsAccess(workspace.currentProject, user.value))
const canEditCurrentProject = computed(() => !authEnabled || access.value.canEdit)
const canRenameCurrentProject = computed(() => canEditCurrentProject.value && !hideOverviewActions.value)
const canOpenSettings = computed(() => canEditCurrentProject.value || access.value.canAdd || access.value.canRemove || access.value.canGrant)

watch(() => workspace.currentProjectId, () => { showSettings.value = false })

function closeProjectList() {
  showProjectList.value = false
}

function toggleProjectList() {
  showProjectList.value = !showProjectList.value
}

watch(() => route.fullPath, closeProjectList)

function closeProjectListOnOutsidePointer(event: PointerEvent) {
  if (!showProjectList.value || !(event.target instanceof Node)) return
  if (!projectListRoot.value?.contains(event.target)) closeProjectList()
}

onMounted(() => document.addEventListener('pointerdown', closeProjectListOnOutsidePointer))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeProjectListOnOutsidePointer))

function openCreateDialog() {
  closeProjectList()
  showCreate.value = true
}

async function selectProject(projectId: string) {
  if (workspace.switching) return
  actionError.value = ''
  if (projectId === workspace.currentProjectId) {
    closeProjectList()
    return
  }
  const project = workspace.projects.find(item => item.projectId === projectId)
  const floor = project?.floors[0]
  if (!floor) {
    actionError.value = '该项目暂无可切换楼层'
    return
  }
  closeProjectList()
  if (isProjectOverview.value) await router.push(projectOverviewRoute(floor.floorId))
  else await workspace.activateFloor(floor.floorId, true)
}

function focusNameInput(select = false) {
  const input = Array.isArray(nameInput.value) ? nameInput.value[0] : nameInput.value
  input?.focus()
  if (select) input?.select()
}

function startEdit(key: string, projectId: string, floorId: string, name: string) {
  if (!canRenameCurrentProject.value || savingEdit.value) return
  actionError.value = ''
  editingKey.value = key
  editingProjectId.value = projectId
  editingFloorId.value = floorId
  editingName.value = name
  editingOriginal.value = name
  nextTick(() => focusNameInput(true))
}

function cancelEdit() {
  if (!savingEdit.value) editingKey.value = ''
}

async function saveEdit() {
  if (!editingKey.value || savingEdit.value) return
  const name = editingName.value.trim()
  if (!name) { actionError.value = '名称不能为空'; focusNameInput(); return }
  if (name === editingOriginal.value) { editingKey.value = ''; return }
  savingEdit.value = true
  actionError.value = ''
  try {
    if (editingKey.value.startsWith('project:')) await workspace.updateProjectName(editingProjectId.value, name)
    else await workspace.updateFloorName(editingProjectId.value, editingFloorId.value, name)
    editingKey.value = ''
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : '名称保存失败'
    nextTick(() => focusNameInput())
  } finally {
    savingEdit.value = false
  }
}

async function addFloor() {
  if (!canEditCurrentProject.value) return
  actionError.value = ''
  if (!floorName.value.trim()) { actionError.value = '请输入楼层名称'; return }
  savingFloor.value = true
  try {
    await workspace.addFloor(floorName.value.trim())
    floorName.value = ''
    addingFloor.value = false
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : '添加楼层失败'
  } finally {
    savingFloor.value = false
  }
}

async function selectSpace(zoneId: string) {
  actionError.value = ''
  if (isCanvasOverview.value) {
    office.setActiveZone(zoneId)
    return
  }
  const blocker = office.zoneEntryBlocker(zoneId)
  if (blocker) {
    actionError.value = blocker
    return
  }
  if (route.name === 'canvas' && zoneId === office.designZoneId) return
  if (!office.enterDesign(zoneId)) return
  if (isProductCanvas.value) {
    if (route.query.zoneId !== zoneId) await router.replace({ path: '/product-canvas', query: { floorId: workspace.currentFloorId, zoneId } })
    return
  }
  const target = productSchemeRoute(workspace.currentFloorId, zoneId, route.query)
  if (route.name !== 'canvas') await router.push(target)
  // 已在画布内时替换当前视图，避免每次切换空间都堆叠历史记录；共享路由会覆盖 mode/view。
  else if (route.query.view !== 'products') await router.replace(target)
}

async function selectFloor(floorId: string) {
  if (workspace.switching) return
  actionError.value = ''
  await workspace.activateFloor(floorId)
  if (workspace.currentFloorId !== floorId || workspace.error || isProjectOverview.value) return
  if (!office.zones.length || !isProjectWorkflow.value) {
    await router.push(office.zones.length ? { path: '/canvas', query: { floorId } } : projectOverviewRoute(floorId))
  }
}
</script>

<template>
  <section class="project-floor-tree min-w-0 max-w-full" aria-label="项目与楼层">
    <ProjectRequirementsPanel v-if="requirements" class="mb-3 px-1 pt-1" />
    <NuxtLink
      v-if="workspace.initialized && !workspace.projects.length && !canCreateProject"
      :to="projectBenchPath"
      class="block hover:bg-cream"
    >
      <span class="mb-1 block px-1 text-[11px] font-medium tracking-wider text-muted">项目与楼层</span>
      <span class="block border-y border-line px-2 py-3 text-[11px] leading-5 text-muted">当前账号暂无可访问项目</span>
    </NuxtLink>
    <div v-else class="relative mb-1 flex flex-wrap items-center justify-between gap-1 px-1">
      <span class="text-[11px] font-medium tracking-wider text-muted">项目与楼层</span>
      <div ref="projectListRoot" class="flex min-w-0 flex-wrap items-center gap-0.5">
        <button v-if="canCreateProject && !hideOverviewActions" class="px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink hover:bg-accent-tint" @click="openCreateDialog">＋ 新建项目</button>
        <button
          v-if="workspace.projects.length && !hideOverviewActions"
          type="button"
          class="px-1.5 py-0.5 text-[11px] font-semibold"
          :class="showProjectList ? 'bg-cream text-bronze-dark' : 'text-bronze-dark hover:bg-cream'"
          :aria-expanded="showProjectList"
          :aria-pressed="showProjectList"
          :aria-controls="projectListId"
          @click="toggleProjectList"
        >项目列表</button>
        <div
          v-if="showProjectList"
          :id="projectListId"
          data-testid="project-list-popover"
          class="absolute right-0 top-[calc(100%+4px)] z-50 max-h-80 w-48 max-w-full overflow-y-auto overscroll-contain border border-line bg-white py-1"
        >
          <button
            v-for="project in workspace.projects"
            :key="project.projectId"
            type="button"
            class="grid w-full gap-0.5 px-3 py-2 text-left text-xs transition disabled:cursor-wait disabled:opacity-60"
            :class="project.projectId === workspace.currentProjectId ? 'bg-cream text-bronze-dark' : 'text-[#5f5b56] hover:bg-bg'"
            :aria-label="`切换到项目 ${project.projectName}`"
            :aria-current="project.projectId === workspace.currentProjectId ? 'true' : undefined"
            :disabled="workspace.switching"
            @click="selectProject(project.projectId)"
          >
            <span class="flex min-w-0 items-center gap-1.5"><strong class="truncate font-semibold" :title="project.projectName">{{ project.projectName }}</strong><span v-if="project.projectId === workspace.currentProjectId" class="shrink-0 text-[10px] font-normal">当前</span></span>
            <span class="truncate text-[10px] leading-4 opacity-75"><template v-if="project.leader">负责人 {{ project.leader.displayName || project.leader.username }} · </template>{{ project.floors.length }} 个楼层<template v-if="project.collaborators.length"> · 协作 {{ project.collaborators.length }} 人</template></span>
          </button>
        </div>
      </div>
    </div>
    <div class="grid min-w-0 grid-cols-1">
      <article v-for="project in visibleProjects" :key="project.projectId" class="min-w-0 border-y border-line bg-white">
        <div class="flex min-w-0 items-center" :class="project.projectId === workspace.currentProjectId ? 'bg-cream' : ''">
          <input v-if="!hideOverviewActions && editingKey === `project:${project.projectId}`" ref="nameInput" v-model="editingName" class="mx-2 min-w-0 flex-1 rounded-none border border-bronze bg-white px-2 py-1 text-xs font-semibold" aria-label="双击编辑项目名称" :disabled="savingEdit" @keydown.enter.prevent="saveEdit" @keydown.esc.prevent="cancelEdit" @blur="saveEdit">
          <button v-else class="min-w-0 flex-1 px-2 py-2 text-left" :aria-expanded="!workspace.collapsedProjectIds.includes(project.projectId)" :title="canRenameCurrentProject ? '单击折叠，双击修改项目名称' : '单击折叠'" @click="workspace.toggleProject(project.projectId)" @dblclick.stop.prevent="startEdit(`project:${project.projectId}`, project.projectId, '', project.projectName)">
            <span class="flex min-w-0 items-center gap-1.5"><span class="shrink-0 text-[10px] text-muted">{{ workspace.collapsedProjectIds.includes(project.projectId) ? '▶' : '▼' }}</span><strong class="min-w-0 truncate text-xs" :title="project.projectName">{{ project.projectName }}</strong></span>
            <span v-if="project.leader" class="mt-0.5 block min-w-0 truncate text-[10px] text-muted">负责人 {{ project.leader.displayName || project.leader.username }}<template v-if="project.collaborators.length"> · 协作 {{ project.collaborators.length }} 人</template></span>
          </button>
          <div v-if="project.projectId === workspace.currentProjectId" class="mr-1.5 flex shrink-0 items-center gap-0.5">
            <button v-if="canOpenSettings && !hideOverviewActions" class="rounded-none px-1 py-0.5 text-[10px] text-bronze-dark hover:bg-white" :title="canEditCurrentProject ? '编辑项目名称和楼层名称' : '管理项目成员'" @click="showSettings = true">{{ canEditCurrentProject ? '编辑' : '成员' }}</button>
            <button v-if="!hideOverviewActions" class="rounded-none px-1 py-0.5 text-[10px] text-bronze-dark hover:bg-white" title="查看或修改客户需求" @click="showRequirements = true">需求</button>
          </div>
        </div>
        <div v-show="!workspace.collapsedProjectIds.includes(project.projectId)" class="grid min-w-0 grid-cols-1 gap-0.5 border-t border-line p-1.5">
          <template v-for="floor in project.floors" :key="floor.floorId">
            <input v-if="!hideOverviewActions && editingKey === `floor:${floor.floorId}`" ref="nameInput" v-model="editingName" class="mx-1 min-w-0 w-[calc(100%_-_0.5rem)] rounded-none border border-bronze bg-white px-2 py-1 text-xs" aria-label="双击编辑楼层名称" :disabled="savingEdit" @keydown.enter.prevent="saveEdit" @keydown.esc.prevent="cancelEdit" @blur="saveEdit">
            <div v-else class="flex min-w-0 items-center rounded-none transition" :class="floor.floorId === workspace.currentFloorId ? 'bg-bronze font-semibold text-white' : 'text-[#5f5b56] hover:bg-bg'">
              <button class="flex min-w-0 flex-1 items-center justify-between px-2 py-1.5 text-left text-xs" :aria-current="floor.floorId === workspace.currentFloorId ? 'page' : undefined" :title="canRenameCurrentProject ? '单击切换楼层，双击修改楼层名称' : '单击切换楼层'" @click="selectFloor(floor.floorId)" @dblclick.stop.prevent="startEdit(`floor:${floor.floorId}`, project.projectId, floor.floorId, floor.floorName)">
                <span class="min-w-0 truncate" :title="floor.floorName">{{ floor.floorName }}</span><span v-if="floor.floorId === workspace.currentFloorId" class="shrink-0 text-[9px] font-normal opacity-80">当前</span>
              </button>
              <button v-if="floor.floorId === workspace.currentFloorId" class="mr-1 shrink-0 rounded-none px-1 py-0.5 text-[10px] hover:bg-white/15" :aria-label="`${workspace.collapsedFloorIds.includes(floor.floorId) ? '展开' : '折叠'}${floor.floorName}空间`" :aria-expanded="!workspace.collapsedFloorIds.includes(floor.floorId)" :title="workspace.collapsedFloorIds.includes(floor.floorId) ? '展开空间' : '折叠空间'" @click="workspace.toggleFloorSpaces(floor.floorId)">
                {{ workspace.collapsedFloorIds.includes(floor.floorId) ? '▶' : '▼' }}
              </button>
            </div>
            <OfficeCanvasDesignSpaceSwitcher
              v-if="floorReady && floor.floorId === workspace.currentFloorId"
              v-show="!workspace.collapsedFloorIds.includes(floor.floorId)"
              :mode="isCanvasOverview ? 'review' : 'design'"
              :zone-id="isCanvasOverview ? office.activeZoneId : office.designZoneId"
              @select="selectSpace"
            />
          </template>
          <button v-if="canEditCurrentProject && !hideOverviewActions && project.projectId === workspace.currentProjectId" class="rounded-none px-2 py-1 text-left text-[11px] text-bronze-dark hover:bg-bg" @click="addingFloor = !addingFloor">＋ 添加新楼层</button>
        </div>
      </article>
    </div>
    <p v-if="canCreateProject && workspace.initialized && !workspace.projects.length" class="border-y border-line px-2 py-3 text-[11px] leading-5 text-muted">当前账号暂无可访问项目</p>
    <form v-if="addingFloor && canEditCurrentProject && !hideOverviewActions" class="mt-1.5 flex gap-1" @submit.prevent="addFloor">
      <input v-model="floorName" class="min-w-0 flex-1 rounded-none border border-line bg-white px-2 py-1.5 text-xs" placeholder="如 3F / B1F" aria-label="新楼层名称">
      <button class="rounded-none bg-bronze px-2 text-xs text-white disabled:opacity-50" :disabled="savingFloor">添加</button>
    </form>
    <p v-if="actionError || workspace.error" role="alert" class="mt-1.5 min-w-0 wrap-break-word px-1 text-[10px] leading-4 text-red-700">{{ actionError || workspace.error }}</p>
    <ProjectCreateDialog v-if="showCreate && canCreateProject && !hideOverviewActions" @close="showCreate = false" />
    <ProjectSettingsDialog v-if="showSettings && canOpenSettings && !hideOverviewActions" @close="showSettings = false" />
    <CustomerRequirementsDialog v-if="showRequirements && !hideOverviewActions" :readonly="!canEditCurrentProject" @close="showRequirements = false" />
  </section>
</template>
