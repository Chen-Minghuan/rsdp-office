import type { AuthUser } from '~/composables/useAuth'
import { apiBase } from '~/utils/apiBase'

export interface DealerTeamMember {
  userId: string
  username: string
  displayName: string
  status: string
}

export interface DealerTeam {
  teamId: string
  name: string
  leaderUserId: string
  version: number
  members: DealerTeamMember[]
}

interface TeamInput {
  name: string
  leaderUserId: string
  memberUserIds: string[]
}

export function canViewDealerTeams(user: AuthUser | null) {
  return user?.workspaceType === 'DEALER' && !user.factorySales
    && (user.role === 'DEALER' || user.role === 'USER')
}

const teamsPath = `${apiBase}/api/v1/office/workspace/teams`

async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path = '', body?: TeamInput) {
  const result = await $fetch<{ code: number; message: string; data: T }>(teamsPath + path, {
    method, credentials: 'include', body, retry: 0,
  })
  if (result.code !== 200) {
    throw Object.assign(new Error(result.message || '小组操作失败'), { code: result.code })
  }
  return result.data
}

/** 小组名单只能用于选人，项目负责人与项目权限由项目接口独立管理。 */
export function useDealerTeams() {
  return {
    listTeams: () => request<DealerTeam[]>('GET'),
    createTeam: (input: TeamInput) => request<DealerTeam>('POST', '', input),
    updateTeam: (teamId: string, input: TeamInput & { version: number }) =>
      request<DealerTeam>('PUT', `/${encodeURIComponent(teamId)}`, input),
    deleteTeam: (teamId: string, version: number) =>
      request<void>('DELETE', `/${encodeURIComponent(teamId)}?version=${version}`),
  }
}
