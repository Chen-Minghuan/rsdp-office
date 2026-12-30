export interface WorkspaceFloor {
  floorId: string
  projectId: string
  floorName: string
  sortOrder: number
  spaceMode?: FloorSpaceMode
  referenceImages: ProjectReferenceImage[]
}

export type FloorSpaceMode = 'UNDECIDED' | 'DOCUMENT_MANUAL' | 'DRAWING_RECOGNITION'

export interface WorkspaceMember extends AssignableUser {
  role: 'LEADER' | 'COLLABORATOR'
  permissions?: ProjectPermission[]
}

export type ProjectPermission = 'READ' | 'EDIT' | 'QUOTE_READ' | 'MARGIN_READ' | 'EXPORT_PROJECT' | 'EXPORT_QUOTE'

export interface ProjectReferenceImage {
  url: string
  name: string
}

export type ProjectBudgetStatus = 'COMPLETE' | 'PENDING_PRICING' | 'UNAVAILABLE'

export interface ProjectBudget {
  budgetTotal: number | null
  budgetStatus: ProjectBudgetStatus
}

export interface AssignableUser {
  userId: string
  username: string
  displayName: string
  factorySales?: boolean
}

export interface ProjectTeam {
  teamId: string
  name: string
}

/** 仅在调整小组关联时提交。版本只校验本次新选的小组。 */
export interface ProjectTeamAssignment {
  teamIds: string[]
  teamVersions: Record<string, number>
  expectedTeamIds?: string[]
}

export interface UpdateProjectMembersRequest extends Partial<ProjectTeamAssignment> {
  leaderUserId: string
  collaboratorUserIds: string[]
  /** 打开弹窗时的所有成员，含负责人。避免保存时覆盖他人刚添加的成员。 */
  expectedMemberIds: string[]
  permissions?: Record<string, ProjectPermission[]>
}

export interface WorkspaceProject {
  projectId: string
  projectName: string
  /** 项目所属工作区；历史项目为空。 */
  workspaceId?: string | null
  /** 所属工作区名称；仅项目列表返回。 */
  workspaceName?: string | null
  /** 系统管理员巡查视图：只读查看全部工作区项目。 */
  auditView?: boolean
  /** 由项目负责人或所属工作区主号人工维护。 */
  status: ProjectStatus
  /** 当前用户是否可修改项目阶段（负责人或工作区主号），由后端按成员关系计算。 */
  canManageStatus: boolean
  canAddMembers?: boolean
  canRemoveMembers?: boolean
  canGrantPermissions?: boolean
  customerRequirements: string
  requirementsRevision: number
  leader: WorkspaceMember | null
  collaborators: WorkspaceMember[]
  teams?: ProjectTeam[]
  floors: WorkspaceFloor[]
  /** 所有楼层区域(kind=zone)总数；仅项目列表返回，单项目接口为 null。 */
  zoneTotal: number | null
  /** 所在楼层方案已确认（交付中）的区域数；仅项目列表返回。 */
  zoneDelivered: number | null
}

export type ProjectStatus = 'DESIGNING' | 'DELIVERING' | 'COMPLETED'

export interface WorkspaceRequirementsSummary {
  keyPoints: string[]
  sourceRevision: number
  cacheHit: boolean
}

export interface WorkspaceRequirementAttachment {
  attachmentId: string
  fileName: string
  fileType: 'pdf' | 'doc' | 'docx'
  fileSize: number
  parseStatus: 'READY' | 'FAILED' | 'PARSING'
  parseError: string | null
  uploadedAt: string
}

export interface WorkspaceRequirementAttachmentChange {
  attachment: WorkspaceRequirementAttachment
  requirementsRevision: number
}

export interface WorkspaceRequirementsSnapshot {
  attachments: WorkspaceRequirementAttachment[]
  requirementsRevision: number
  customerRequirements: string
}

export interface CreateProjectRequest extends Partial<ProjectTeamAssignment> {
  projectName: string
  customerRequirements: string
  floors: Array<{ floorName: string; sortOrder: number }>
  leaderUserId?: string
  collaboratorUserIds?: string[]
}

export interface SpaceStructureSpace {
  spaceId: string | null
  name: string
  sortOrder?: number
  canvasZoneId?: string | null
  functionalZone?: string | null
}

export interface SpaceStructureZone {
  zoneId: string | null
  name: string
  color: string
  sortOrder?: number
  spaces: SpaceStructureSpace[]
}

export interface SpaceStructureFloor {
  floorId: string | null
  floorName: string
  sortOrder?: number
  spaceMode?: FloorSpaceMode
  zones: SpaceStructureZone[]
  ungroupedSpaces: SpaceStructureSpace[]
}

export interface SpaceStructure {
  projectId?: string
  revision?: number
  floors: SpaceStructureFloor[]
  deletedFloorIds?: string[]
  deletedZoneIds?: string[]
  deletedSpaceIds?: string[]
  newFunctionalZoneNames?: string[]
}

export interface SpaceStructureDraft {
  floors: Array<{
    floorName: string
    zones: Array<{ name: string; color: string | null; spaces: string[] }>
    ungroupedSpaces: string[]
  }>
}

export interface SpaceDocumentInspect {
  pageCount: number
}

export const DEFAULT_WORKSPACE_ID = 'OFFICE-PROJECT-001'

export interface CanvasStructureSpace {
  spaceId: string
  zoneId: string | null
  name: string
  sortOrder: number
  canvasZoneId: string | null
  functionalZone: string | null
}

export interface CanvasStructureRestore {
  expectedSpaces: CanvasStructureSpace[]
  spaces: CanvasStructureSpace[]
}

export interface CanvasStructureChange {
  previousSpaces: CanvasStructureSpace[]
  currentSpaces: CanvasStructureSpace[]
}
