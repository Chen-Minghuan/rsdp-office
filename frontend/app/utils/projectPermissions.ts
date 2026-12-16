import type { AuthUser } from '~/composables/useAuth'
import type { ProjectPermission, WorkspaceProject } from '~/types/workspace'

function memberFor(project: WorkspaceProject | null | undefined, userId: string | undefined) {
  if (!project || !userId) return
  return project.leader?.userId === userId
    ? project.leader
    : project.collaborators.find(item => item.userId === userId)
}

export function projectPermissionsFor(project: WorkspaceProject | null | undefined, userId: string | undefined): ProjectPermission[] {
  return memberFor(project, userId)?.permissions ?? []
}

/** 以当前项目返回的操作权限为准。旧项目数据缺少这些字段时，按本人在该项目中的身份推断。 */
export function projectSettingsAccess(project: WorkspaceProject | null, user: AuthUser | null) {
  const member = memberFor(project, user?.userId)
  if (!project || !user || member?.factorySales) return { canEdit: false, canAdd: false, canRemove: false, canGrant: false }
  const owner = user.role === 'DEALER'
  const internal = user.role === 'USER' && !!member?.permissions?.includes('READ')
  return {
    canEdit: owner || !!(internal && member?.permissions?.includes('EDIT')),
    canAdd: project.canAddMembers ?? (owner || internal),
    canRemove: project.canRemoveMembers ?? (owner || (internal && project.leader?.userId === user.userId)),
    canGrant: project.canGrantPermissions ?? owner,
  }
}
