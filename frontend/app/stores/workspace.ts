import { defineStore } from 'pinia'
import type { CreateProjectRequest, SpaceStructure, UpdateProjectMembersRequest, WorkspaceProject, WorkspaceRequirementAttachment, WorkspaceRequirementAttachmentChange } from '~/types/workspace'
import { authEnabled, useAuth } from '~/composables/useAuth'
import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

const SELECTION_KEY = 'rsdp-office-workspace-v1'
let activeFloorTransition: { floorId: string, completion: Promise<void> } | null = null
let spaceStructureRequestVersion = 0
// 删除 API 在途期间的楼层 ID：这段时间楼层仍在列表中，但即将移除，新切换不得进入。
const pendingFloorDeletions = new Set<string>()
// 项目列表在本地增删改后递增；先于这些修改发出的列表重取响应不得覆盖本地结果。
let projectListVersion = 0

interface RequirementAttachmentState {
  sessionGeneration: number
  items: WorkspaceRequirementAttachment[]
  listError: string
  actionError: string
  requestId: number
  loading: boolean
  operation: 'upload' | 'delete' | null
}

function attachmentFailure(cause: unknown) {
  const error = cause as { statusCode?: number, code?: number, data?: { code?: number, message?: string } } | null
  return {
    code: error?.statusCode ?? error?.data?.code ?? error?.code,
    message: error?.data?.message || (cause instanceof Error ? cause.message : ''),
  }
}

function selectionStorageKey() {
  return authEnabled ? `${SELECTION_KEY}:${useAuth().storageScope.value}` : SELECTION_KEY
}

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({
    projects: [] as WorkspaceProject[],
    currentProjectId: '',
    currentFloorId: '',
    quoteProjectId: '',
    collapsedProjectIds: [] as string[],
    collapsedFloorIds: [] as string[],
    statusOverrides: {} as Record<string, { status: import('~/types/workspace').ProjectStatus, at: number }>,
    requirementAttachmentStates: {} as Record<string, RequirementAttachmentState>,
    spaceStructure: null as SpaceStructure | null,
    spaceStructureProjectId: '',
    spaceStructureLoading: false,
    spaceStructureError: '',
    initialized: false,
    loading: false,
    switching: false,
    error: '',
  }),
  getters: {
    currentProject: state => state.projects.find(project => project.projectId === state.currentProjectId) || null,
    currentFloor: state => state.projects.flatMap(project => project.floors).find(floor => floor.floorId === state.currentFloorId) || null,
    currentProjectName(): string { return this.currentProject?.projectName || '未选择项目' },
    currentFloorName(): string { return this.currentFloor?.floorName || '未选择楼层' },
  },
  actions: {
    async updateProjectStatus(projectId: string, status: import('~/types/workspace').ProjectStatus) {
      const scope = useAuth().storageScope.value
      const updated = await useWorkspaceApi().updateProjectStatus(projectId, status)
      if (scope !== useAuth().storageScope.value) return
      // 记录保存时间：先于本次保存发出的列表重取响应不得覆盖刚保存的阶段。
      this.statusOverrides[projectId] = { status: updated.status, at: Date.now() }
      const project = this.projects.find(item => item.projectId === projectId)
      if (project) project.status = updated.status
    },
    withStatusOverrides(projects: WorkspaceProject[], requestedAt: number) {
      return projects.map(project => {
        const override = this.statusOverrides[project.projectId]
        return override && override.at >= requestedAt ? { ...project, status: override.status } : project
      })
    },
    rememberSelection() {
      if (import.meta.client) localStorage.setItem(selectionStorageKey(), JSON.stringify({ projectId: this.currentProjectId, floorId: this.currentFloorId, collapsed: this.collapsedProjectIds, collapsedFloors: this.collapsedFloorIds }))
    },
    restoreSelection() {
      if (!import.meta.client) return
      try {
        const saved = JSON.parse(localStorage.getItem(selectionStorageKey()) || 'null')
        const route = useRoute()
        const requestedFloor = typeof route.query.floorId === 'string' ? route.query.floorId : saved?.floorId
        const floor = this.projects.flatMap(project => project.floors).find(item => item.floorId === requestedFloor)
          || this.projects[0]?.floors[0]
        if (floor) {
          this.currentFloorId = floor.floorId
          this.currentProjectId = floor.projectId
        } else {
          this.currentFloorId = ''
          this.currentProjectId = ''
        }
        if (Array.isArray(saved?.collapsed)) this.collapsedProjectIds = saved.collapsed.filter((id: unknown): id is string => typeof id === 'string')
        if (Array.isArray(saved?.collapsedFloors)) this.collapsedFloorIds = saved.collapsedFloors.filter((id: unknown): id is string => typeof id === 'string')
      } catch { /* Ignore an invalid local selection and use the first available floor. */ }
    },
    async init() {
      if (this.initialized || this.loading) return
      this.loading = true
      this.error = ''
      const scope = useAuth().storageScope.value
      try {
        const projects = await useWorkspaceApi().listProjects()
        if (scope !== useAuth().storageScope.value) return
        this.projects = projects
        this.initialized = true
      } catch (error) {
        if (scope !== useAuth().storageScope.value) return
        // 失败不锁定初始化，也不伪造默认项目；保留真实错误供页面重试。
        this.projects = []
        this.error = error instanceof Error ? error.message : '项目列表暂时不可用'
      } finally {
        if (scope === useAuth().storageScope.value) {
          this.restoreSelection()
          this.loading = false
        }
      }
    },
    // 派生字段（区域进度）只能由列表接口给出；进入工作台列表时静默重取，
    // 保留现有数据避免闪烁，不触碰 office 画布状态。首次加载仍由 init() 负责。
    // 重取请求发出后人工保存的阶段以 statusOverrides 为准，不被迟到的旧响应覆盖。
    // 请求发出后发生的本地增删改会递增 projectListVersion，使本次响应整体失效。
    async refreshProjects() {
      if (!this.initialized || this.loading) return
      this.loading = true
      const scope = useAuth().storageScope.value
      const requestedAt = Date.now()
      const version = projectListVersion
      try {
        const projects = await useWorkspaceApi().listProjects()
        if (scope !== useAuth().storageScope.value || version !== projectListVersion) return
        this.projects = this.withStatusOverrides(projects, requestedAt)
        this.error = ''
      } catch (error) {
        if (scope === useAuth().storageScope.value && version === projectListVersion) this.error = error instanceof Error ? error.message : '项目列表暂时不可用'
      } finally {
        if (scope === useAuth().storageScope.value) this.loading = false
      }
    },
    async refresh(loadFloor: boolean) {
      useOfficeStore().$reset()
      this.$reset()
      await this.init()
      if (loadFloor) await useOfficeStore().init()
    },
    selectFloorContext(floorId: string) {
      const floor = this.projects.flatMap(project => project.floors).find(item => item.floorId === floorId)
      if (!floor) return
      this.currentFloorId = floor.floorId
      this.currentProjectId = floor.projectId
      this.rememberSelection()
    },
    async activateFloor(floorId: string, openOverview = false) {
      const floor = this.projects.flatMap(project => project.floors).find(item => item.floorId === floorId)
      if (!floor || pendingFloorDeletions.has(floorId)) return
      const router = useRouter()
      const sourceRoute = router.currentRoute.value
      const office = useOfficeStore()
      if (floorId === this.currentFloorId && office.initialized && office.workspaceId === floorId) {
        if (openOverview) await router.push(projectOverviewRoute(floorId))
        return
      }
      // 同一楼层的重复请求等待当前加载结束，避免同时切换画布和清单。
      if (this.switching) {
        if (activeFloorTransition?.floorId === floorId) await activeFloorTransition.completion
        if (openOverview && floorId === this.currentFloorId && office.initialized && office.workspaceId === floorId) await router.push(projectOverviewRoute(floorId))
        return
      }
      let finishTransition!: () => void
      const completion = new Promise<void>(resolve => { finishTransition = resolve })
      activeFloorTransition = { floorId, completion }
      this.switching = true
      this.error = ''
      try {
        this.currentFloorId = floor.floorId
        this.currentProjectId = floor.projectId
        this.rememberSelection()
        await office.activateFloor(floor.floorId)
        if (openOverview) await router.push(projectOverviewRoute(floorId))
        else if (router.currentRoute.value === sourceRoute && sourceRoute.query.floorId !== floorId) {
          const { name, path, query } = router.currentRoute.value
          // 楼层数据就绪后同步地址。
          const overview = (name === 'workspace-project-bench' || path === projectBenchPath) && query.view === 'overview'
          const design = (name === 'canvas' || path === '/canvas') && query.mode === 'design'
          await router.replace(overview ? projectOverviewRoute(floorId) : {
            path,
            query: { floorId, mode: design ? 'design' : undefined, view: design && query.view === 'products' ? 'products' : undefined },
          })
        }
      } catch (error) {
        this.error = error instanceof Error ? error.message : '楼层切换失败'
      } finally {
        this.switching = false
        finishTransition()
        if (activeFloorTransition?.completion === completion) activeFloorTransition = null
      }
    },
    toggleProject(projectId: string) {
      this.collapsedProjectIds = this.collapsedProjectIds.includes(projectId)
        ? this.collapsedProjectIds.filter(id => id !== projectId)
        : [...this.collapsedProjectIds, projectId]
      this.rememberSelection()
    },
    toggleFloorSpaces(floorId: string) {
      this.collapsedFloorIds = this.collapsedFloorIds.includes(floorId)
        ? this.collapsedFloorIds.filter(id => id !== floorId)
        : [...this.collapsedFloorIds, floorId]
      this.rememberSelection()
    },
    async createProject(payload: CreateProjectRequest) {
      const project = await useWorkspaceApi().createProject(payload)
      this.projects = [...this.projects, project]
      projectListVersion++
      this.rememberSelection()
      await this.activateFloor(project.floors[0]!.floorId, true)
      return project
    },
    async addFloor(floorName: string) {
      if (!this.currentProject) throw new Error('请先选择项目')
      const floor = await useWorkspaceApi().addFloor(this.currentProject.projectId, floorName)
      const project = this.projects.find(item => item.projectId === floor.projectId)
      if (project) {
        project.floors.push(floor)
        project.floors.sort((a, b) => a.sortOrder - b.sortOrder)
      }
      projectListVersion++
      this.collapsedProjectIds = this.collapsedProjectIds.filter(id => id !== this.currentProjectId)
      await this.activateFloor(floor.floorId, true)
      return floor
    },
    /** 仅创建楼层并回写项目缓存，不切换当前楼层（供项目总览等页内新增使用）。 */
    async createFloor(projectId: string, floorName: string) {
      const floor = await useWorkspaceApi().addFloor(projectId, floorName)
      const project = this.projects.find(item => item.projectId === projectId)
      if (project) {
        project.floors.push(floor)
        project.floors.sort((a, b) => a.sortOrder - b.sortOrder)
      }
      projectListVersion++
      return floor
    },
    async updateProjectName(projectId: string, projectName: string) {
      const updated = await useWorkspaceApi().updateProject(projectId, projectName)
      const project = this.projects.find(item => item.projectId === projectId)
      if (project) project.projectName = updated.projectName
    },
    async updateFloorName(projectId: string, floorId: string, floorName: string) {
      const updated = await useWorkspaceApi().updateFloor(projectId, floorId, floorName)
      const floor = this.projects.find(project => project.projectId === projectId)?.floors.find(item => item.floorId === floorId)
      if (floor) Object.assign(floor, updated)
    },
    async deleteFloor(floorId: string) {
      const target = this.projects.find(item => item.floors.some(floor => floor.floorId === floorId))
      if (!target) throw new Error('楼层不存在')
      const projectId = target.projectId
      // 目标楼层存在在途切换时先等其落定：activateFloor 会提前设置 currentFloorId，
      // 不等的话切换仍会继续加载即将删除的楼层，且接管切换会被 switching 短路。
      if (activeFloorTransition?.floorId === floorId) await activeFloorTransition.completion
      pendingFloorDeletions.add(floorId)
      try {
        await useWorkspaceApi().deleteFloor(projectId, floorId)
      } finally {
        pendingFloorDeletions.delete(floorId)
      }
      // await 期间列表可能已被重取整体替换：重新查找当前对象再修改，并使在途响应失效。
      const project = this.projects.find(item => item.projectId === projectId)
      if (project) project.floors = project.floors.filter(floor => floor.floorId !== floorId)
      projectListVersion++
      // 浏览器侧残留的草稿与图纸缓存尽力清理，失败不阻塞删除。
      void clearFloorClientData(floorId)
      if (this.currentFloorId !== floorId) return
      // 删除的是当前激活楼层：重置画布并切换到同项目剩余楼层（后端保证至少保留一个）。
      useOfficeStore().$reset()
      const nextFloor = this.projects.find(item => item.projectId === projectId)?.floors[0]
      if (nextFloor) await this.activateFloor(nextFloor.floorId)
    },
    async updateProjectDetails(projectName: string, floors: Array<{ floorId: string; floorName: string }>) {
      if (!this.currentProject) throw new Error('请先选择项目')
      const projectId = this.currentProject.projectId
      await this.updateProjectName(projectId, projectName)
      for (const floor of floors) {
        const current = this.currentProject?.floors.find(item => item.floorId === floor.floorId)
        if (!current || current.floorName === floor.floorName) continue
        await this.updateFloorName(projectId, floor.floorId, floor.floorName)
      }
    },
    async updateRequirements(customerRequirements: string, projectId = this.currentProjectId) {
      if (!this.projects.some(item => item.projectId === projectId)) throw new Error('请先选择项目')
      const updated = await useWorkspaceApi().updateRequirements(projectId, customerRequirements)
      const project = this.projects.find(item => item.projectId === updated.projectId)
      if (project && updated.requirementsRevision >= project.requirementsRevision) {
        project.customerRequirements = updated.customerRequirements
        project.requirementsRevision = updated.requirementsRevision
        projectListVersion++
      }
      return updated
    },
    requirementAttachmentState(projectId: string) {
      const sessionGeneration = useAuth().sessionGeneration.value
      const existing = this.requirementAttachmentStates[projectId]
      if (existing?.sessionGeneration === sessionGeneration) return existing
      this.requirementAttachmentStates[projectId] = {
        sessionGeneration, items: [], listError: '', actionError: '', requestId: 0, loading: false, operation: null,
      }
      return this.requirementAttachmentStates[projectId]!
    },
    async loadRequirementAttachments(projectId: string, refresh = false) {
      const auth = useAuth()
      const state = this.requirementAttachmentState(projectId)
      if (state.loading && !refresh) return
      const requestedRevision = this.projects.find(item => item.projectId === projectId)?.requirementsRevision
      const requestId = ++state.requestId
      const isCurrent = () => state.requestId === requestId
        && state.sessionGeneration === auth.sessionGeneration.value
        && this.requirementAttachmentStates[projectId] === state
      state.loading = true
      state.listError = ''
      try {
        const snapshot = await useWorkspaceApi().listRequirementAttachments(projectId)
        if (!isCurrent()) return
        const project = this.projects.find(item => item.projectId === projectId)
        if (!project || snapshot.requirementsRevision < project.requirementsRevision) return
        if (project.requirementsRevision !== snapshot.requirementsRevision) projectListVersion++
        project.customerRequirements = snapshot.customerRequirements
        project.requirementsRevision = snapshot.requirementsRevision
        state.items = snapshot.attachments
      } catch (cause) {
        if (!isCurrent()) return
        const project = this.projects.find(item => item.projectId === projectId)
        if (project?.requirementsRevision !== requestedRevision) return
        state.items = []
        state.listError = attachmentFailure(cause).message || '附件列表加载失败'
      } finally {
        if (isCurrent()) state.loading = false
      }
    },
    applyRequirementAttachmentChange(projectId: string, change: WorkspaceRequirementAttachmentChange, deleted = false) {
      const project = this.projects.find(item => item.projectId === projectId)
      if (!project || change.requirementsRevision < project.requirementsRevision) return
      const state = this.requirementAttachmentState(projectId)
      const items = state.items.filter(item => item.attachmentId !== change.attachment.attachmentId)
      state.items = deleted ? items : [...items, change.attachment]
      project.requirementsRevision = change.requirementsRevision
      projectListVersion++
    },
    async uploadRequirementAttachments(projectId: string, files: File[]) {
      const auth = useAuth()
      const state = this.requirementAttachmentState(projectId)
      if (!files.length || state.operation || auth.sessionChangePending.value) return
      const sessionChangeVersion = auth.sessionChangeVersion.value
      const isCurrent = () => state.sessionGeneration === auth.sessionGeneration.value
        && this.requirementAttachmentStates[projectId] === state
      const canContinue = () => isCurrent() && !auth.sessionChangePending.value
        && sessionChangeVersion === auth.sessionChangeVersion.value
      const api = useWorkspaceApi()
      state.operation = 'upload'
      state.actionError = ''
      try {
        for (const file of files) {
          if (!canContinue()) break
          if (!/\.(pdf|doc|docx)$/i.test(file.name)) {
            state.actionError = `${file.name}：仅支持 PDF、DOC、DOCX 文件`
            continue
          }
          try {
            const change = await api.uploadRequirementAttachment(projectId, file)
            if (!canContinue()) break
            this.applyRequirementAttachmentChange(projectId, change)
          } catch (cause) {
            if (!canContinue()) break
            const failure = attachmentFailure(cause)
            state.actionError = `${file.name}：${failure.message || '附件上传失败'}`
            if (failure.code === 401 || failure.code === 409) break
          }
        }
      } finally {
        if (isCurrent()) {
          state.operation = null
          void this.loadRequirementAttachments(projectId, true)
        }
      }
    },
    async deleteRequirementAttachment(projectId: string, attachmentId: string) {
      const auth = useAuth()
      const state = this.requirementAttachmentState(projectId)
      if (state.operation || auth.sessionChangePending.value) return
      const isCurrent = () => state.sessionGeneration === auth.sessionGeneration.value
        && this.requirementAttachmentStates[projectId] === state
      state.operation = 'delete'
      state.actionError = ''
      try {
        const change = await useWorkspaceApi().deleteRequirementAttachment(projectId, attachmentId)
        if (isCurrent()) this.applyRequirementAttachmentChange(projectId, change, true)
      } catch (cause) {
        if (isCurrent()) state.actionError = attachmentFailure(cause).message || '附件删除失败'
      } finally {
        if (isCurrent()) {
          state.operation = null
          void this.loadRequirementAttachments(projectId, true)
        }
      }
    },
    async updateMembers(projectId: string, payload: UpdateProjectMembersRequest) {
      const scope = useAuth().storageScope.value
      const updated = await useWorkspaceApi().replaceMembers(projectId, payload)
      if (scope !== useAuth().storageScope.value) return
      const project = this.projects.find(item => item.projectId === projectId)
      if (project) {
        projectListVersion++
        project.leader = updated.leader
        project.collaborators = updated.collaborators
        project.teams = updated.teams
        project.canAddMembers = updated.canAddMembers
        project.canRemoveMembers = updated.canRemoveMembers
        project.canGrantPermissions = updated.canGrantPermissions
        project.canManageStatus = updated.canManageStatus
      }
      return updated
    },
    async loadSpaceStructure(projectId: string, force = false) {
      if (!projectId || projectId !== this.currentProjectId) return null
      if (!force && this.spaceStructureProjectId === projectId && this.spaceStructure) return this.spaceStructure
      const scope = useAuth().storageScope.value
      const requestVersion = ++spaceStructureRequestVersion
      const isCurrent = () => requestVersion === spaceStructureRequestVersion && projectId === this.currentProjectId
        && scope === useAuth().storageScope.value
      this.spaceStructureLoading = true
      this.spaceStructureError = ''
      try {
        const structure = await useWorkspaceApi().getSpaceStructure(projectId)
        if (!isCurrent()) return null
        this.spaceStructure = structure
        this.spaceStructureProjectId = projectId
        return structure
      } catch (error) {
        if (!isCurrent()) return null
        if (this.spaceStructureProjectId === projectId) {
          this.spaceStructure = null
          this.spaceStructureProjectId = ''
        }
        this.spaceStructureError = error instanceof Error ? error.message : '空间结构加载失败'
        return null
      } finally {
        if (requestVersion === spaceStructureRequestVersion) this.spaceStructureLoading = false
      }
    },
    async saveSpaceStructure(projectId: string, structure: SpaceStructure) {
      const scope = useAuth().storageScope.value
      const saved = await useWorkspaceApi().saveSpaceStructure(projectId, structure)
      if (scope === useAuth().storageScope.value && projectId === this.currentProjectId) {
        spaceStructureRequestVersion++
        this.spaceStructure = saved
        this.spaceStructureProjectId = projectId
        this.spaceStructureLoading = false
        this.spaceStructureError = ''
      }
      return saved
    },
  },
})
