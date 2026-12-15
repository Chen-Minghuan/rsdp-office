export type WorkspaceType = 'DEALER' | 'FACTORY'

export function workspaceTypeLabel(type?: WorkspaceType | null) {
  return type === 'FACTORY' ? '工厂工作区' : '经销商工作区'
}

export function workspaceOwnerLabel(type?: WorkspaceType | null) {
  return type === 'FACTORY' ? '工厂工作区主号' : '经销商主号'
}

/** 账号管理和入口人数只统计主号可管理的普通员工。 */
export function isWorkspaceEmployee(member: { userId: string; role: string; source: string | null }, ownerId?: string) {
  return member.userId !== ownerId && member.role === 'USER' && member.source !== 'FACTORY_SALES'
}
