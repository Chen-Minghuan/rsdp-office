import type { AssignableUser, CreateProjectRequest, ProjectBudget, ProjectReferenceImage, SpaceDocumentInspect, SpaceStructure, SpaceStructureDraft, UpdateProjectMembersRequest, WorkspaceFloor, WorkspaceProject, WorkspaceRequirementAttachmentChange, WorkspaceRequirementsSnapshot, WorkspaceRequirementsSummary } from '~/types/workspace'
import type { FloorSpacePlan, FloorSpacePlanChange } from '~/types/spacePlan'
import { requestOfficeApi } from '~/composables/useOfficeApi'
import { apiBase } from '~/utils/apiBase'
import type { DecisionExtractResponse, DecisionProfile, DecisionSaveResponse } from '~/utils/decisionCard'
import type { ProjectSpaceCategory } from '~/utils/spatial/spaceCategories'

interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await $fetch<ApiResponse<T>>(`${apiBase}${path}`, {
    method: method as any,
    body: body as any,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  })
  if (response.code !== 200) throw new Error(response.message || '请求失败')
  return response.data
}

type FloorDto = Omit<WorkspaceFloor, 'floorName'> & { name: string }
type ProjectDto = Omit<WorkspaceProject, 'projectName' | 'floors'> & {
  name: string
  floors: FloorDto[]
}

function floorFromDto(dto: FloorDto): WorkspaceFloor {
  return { ...dto, floorName: dto.name, referenceImages: dto.referenceImages ?? [] }
}

function projectFromDto(dto: ProjectDto): WorkspaceProject {
  return {
    ...dto,
    projectName: dto.name,
    workspaceName: dto.workspaceName ?? null,
    auditView: dto.auditView ?? false,
    status: dto.status ?? 'DESIGNING',
    canManageStatus: dto.canManageStatus ?? false,
    leader: dto.leader ?? null,
    collaborators: dto.collaborators ?? [],
    floors: (dto.floors || []).map(floorFromDto),
    zoneTotal: dto.zoneTotal ?? null,
    zoneDelivered: dto.zoneDelivered ?? null,
  }
}

/** 上传接口返回绝对地址；保存到项目时统一转回站内相对路径。 */
export function toRelativeUploadPath(url: string): string {
  const value = (url || '').trim()
  if (value.startsWith('/uploads/images/')) return value
  try {
    const parsed = new URL(value)
    if (parsed.pathname.startsWith('/uploads/images/')) return parsed.pathname
  } catch { /* Not an absolute URL; fall through to the original value. */ }
  return value
}

export function useWorkspaceApi() {
  const activityVersion = useProjectActivityVersion()
  async function recordActivity<T>(result: Promise<T>): Promise<T> {
    const data = await result
    activityVersion.value++
    return data
  }

  const requirementsPath = (projectId: string) => `/api/v1/office/projects/${encodeURIComponent(projectId)}/requirements`
  const spaceStructurePath = (projectId: string) => `/api/v1/office/projects/${encodeURIComponent(projectId)}/space-structure`
  const spaceCategoriesPath = (projectId: string) => `/api/v1/office/projects/${encodeURIComponent(projectId)}/space-categories`
  const spacePlanPath = (projectId: string) => `/api/v1/office/projects/${encodeURIComponent(projectId)}/space-plan`
  return {
    listSpaceCategories: (projectId: string) => request<ProjectSpaceCategory[]>('GET', spaceCategoriesPath(projectId)),
    activateSpaceCategory: (projectId: string, name: string) => request<ProjectSpaceCategory>('POST', spaceCategoriesPath(projectId), { name }),
    renameSpaceCategory: (projectId: string, name: string, newName: string) => request<ProjectSpaceCategory>('POST', spaceCategoriesPath(projectId) + '/rename', { name, newName }),
    archiveSpaceCategory: (projectId: string, name: string) => request<ProjectSpaceCategory>('POST', spaceCategoriesPath(projectId) + '/remove', { name }),
    readSpacePlan: (projectId: string) => requestOfficeApi<FloorSpacePlan[]>('GET', spacePlanPath(projectId)),
    saveSpacePlan: (projectId: string, floors: FloorSpacePlanChange[]) =>
      requestOfficeApi<FloorSpacePlan[]>('PUT', spacePlanPath(projectId), { body: { floors } }),
    listProjects: async () => (await request<ProjectDto[]>('GET', '/api/v1/office/projects?includeBudget=false')).map(projectFromDto),
    listProjectBudgets: () => request<Record<string, ProjectBudget>>('GET', '/api/v1/office/projects/budgets'),
    updateProjectStatus: (projectId: string, status: import('~/types/workspace').ProjectStatus) => recordActivity(request<{ status: import('~/types/workspace').ProjectStatus }>('PATCH', `/api/v1/office/projects/${encodeURIComponent(projectId)}/status`, { status })),
    createProject: async (payload: CreateProjectRequest) => projectFromDto(await recordActivity(request<ProjectDto>('POST', '/api/v1/office/projects', {
      name: payload.projectName,
      customerRequirements: payload.customerRequirements,
      floors: payload.floors.map(floor => ({ name: floor.floorName })),
      leaderUserId: payload.leaderUserId || undefined,
      teamIds: payload.teamIds,
      teamVersions: payload.teamVersions,
      collaboratorUserIds: payload.collaboratorUserIds?.length ? payload.collaboratorUserIds : undefined,
    }))),
    addFloor: async (projectId: string, floorName: string) => floorFromDto(await request<FloorDto>('POST', `/api/v1/office/projects/${projectId}/floors`, { name: floorName })),
    updateProject: async (projectId: string, projectName: string) => projectFromDto(await request<ProjectDto>('PATCH', `/api/v1/office/projects/${projectId}`, { name: projectName })),
    updateFloor: async (projectId: string, floorId: string, floorName: string) => floorFromDto(await request<FloorDto>('PATCH', `/api/v1/office/projects/${projectId}/floors/${floorId}`, { name: floorName })),
    deleteFloor: (projectId: string, floorId: string) => recordActivity(request<null>('DELETE', `/api/v1/office/projects/${projectId}/floors/${floorId}`)),
    updateFloorReferences: async (projectId: string, floorId: string, referenceImages: ProjectReferenceImage[]) =>
      floorFromDto(await request<FloorDto>('PUT', `/api/v1/office/projects/${projectId}/floors/${floorId}/references`, { referenceImages })),
    updateRequirements: async (projectId: string, customerRequirements: string) =>
      projectFromDto(await requestOfficeApi<ProjectDto>('PATCH', requirementsPath(projectId), { body: { customerRequirements } })),
    summarizeRequirements: (projectId: string, requirementsRevision: number) =>
      requestOfficeApi<WorkspaceRequirementsSummary>('POST', `${requirementsPath(projectId)}/summary`, { body: { requirementsRevision } }),
    updateRequirementSummaryPoint: (projectId: string, requirementsRevision: number, index: number, text: string) =>
      requestOfficeApi<WorkspaceRequirementsSummary>('PATCH', `${requirementsPath(projectId)}/summary`, {
        body: { requirementsRevision, index, text },
      }),
    extractDecisionCard: (projectId: string, requirementsRevision: number) =>
      requestOfficeApi<DecisionExtractResponse>('POST', `${requirementsPath(projectId)}/decision-card/extract`, { body: { requirementsRevision } }),
    saveDecisionAnswers: (projectId: string, requirementsRevision: number, answers: DecisionProfile) =>
      requestOfficeApi<DecisionSaveResponse>('PUT', `${requirementsPath(projectId)}/decision-card/answers`, { body: { requirementsRevision, answers } }),
    listRequirementAttachments: async (projectId: string) => {
      const snapshot = await requestOfficeApi<WorkspaceRequirementsSnapshot>('GET', `${requirementsPath(projectId)}/attachments`)
      if (!Array.isArray(snapshot?.attachments) || !Number.isInteger(snapshot.requirementsRevision)
        || typeof snapshot.customerRequirements !== 'string') throw new Error('附件列表响应无效')
      return snapshot
    },
    uploadRequirementAttachment: (projectId: string, file: File) => {
      const body = new FormData()
      body.append('file', file)
      return requestOfficeApi<WorkspaceRequirementAttachmentChange>('POST', `${requirementsPath(projectId)}/attachments`, { body })
    },
    deleteRequirementAttachment: (projectId: string, attachmentId: string) =>
      requestOfficeApi<WorkspaceRequirementAttachmentChange>('DELETE', `${requirementsPath(projectId)}/attachments/${encodeURIComponent(attachmentId)}`),
    analyzeRequirementAttachments: async (projectId: string, files: File[], attachmentIds: string[]) => {
      const body = new FormData()
      for (const file of files) body.append('files', file)
      for (const attachmentId of attachmentIds) body.append('attachmentIds', attachmentId)
      const result = await requestOfficeApi<{ conclusion: string }>('POST', `${requirementsPath(projectId)}/analyze`, { body })
      if (!result || typeof result.conclusion !== 'string') throw new Error('需求解析结果无效')
      return result
    },
    getSpaceStructure: async (projectId: string) => {
      const structure = await requestOfficeApi<SpaceStructure>('GET', spaceStructurePath(projectId))
      if (!structure || !Array.isArray(structure.floors)) throw new Error('空间结构响应无效')
      return structure
    },
    saveSpaceStructure: async (projectId: string, structure: SpaceStructure) => {
      const saved = await requestOfficeApi<SpaceStructure>('PUT', spaceStructurePath(projectId), { body: structure })
      if (!saved || !Array.isArray(saved.floors)) throw new Error('空间结构响应无效')
      return saved
    },
    reorderSpaceFloor: async (projectId: string, floorId: string, revision: number, spaceIds: string[]) => {
      const saved = await requestOfficeApi<SpaceStructure>('PUT', `${spaceStructurePath(projectId)}/floors/${encodeURIComponent(floorId)}/order`, {
        body: { revision, spaceIds },
      })
      if (!saved || !Array.isArray(saved.floors)) throw new Error('空间结构响应无效')
      return saved
    },
    inspectSpaceDocument: async (projectId: string, file: File) => {
      const body = new FormData()
      body.append('file', file)
      const result = await requestOfficeApi<SpaceDocumentInspect>('POST', `${spaceStructurePath(projectId)}/inspect`, { body })
      if (!result || !Number.isInteger(result.pageCount)) throw new Error('文档页数响应无效')
      return result
    },
    parseSpaceDocument: async (projectId: string, file: File, pages?: string) => {
      const body = new FormData()
      body.append('file', file)
      const query = pages ? `?pages=${encodeURIComponent(pages)}` : ''
      const draft = await requestOfficeApi<SpaceStructureDraft>('POST', `${spaceStructurePath(projectId)}/parse${query}`, { body })
      if (!draft || !Array.isArray(draft.floors)) throw new Error('解析结果响应无效')
      return draft
    },
    listAssignableUsers: (keyword?: string, projectId?: string) => {
      const query = new URLSearchParams()
      if (keyword) query.set('keyword', keyword)
      if (projectId) query.set('projectId', projectId)
      return request<AssignableUser[]>('GET', `/api/v1/office/users/assignable${query.size ? `?${query}` : ''}`)
    },
    replaceMembers: async (projectId: string, payload: UpdateProjectMembersRequest) =>
      projectFromDto(await recordActivity(request<ProjectDto>('PUT', `/api/v1/office/projects/${encodeURIComponent(projectId)}/members`, payload))),
  }
}
