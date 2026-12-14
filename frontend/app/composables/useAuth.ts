import type { WorkspaceType } from '~/utils/workspaceType'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8082').replace(/\/$/, '')

export const authEnabled = !import.meta.dev || import.meta.env.VITE_AUTH_ENABLED !== '0'

interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

export interface AuthUser {
  userId: string
  username: string
  displayName: string
  role: string
  workspaceType?: WorkspaceType | null
  factorySales?: boolean
}

export interface LoginOptions {
  rememberMe?: boolean
  captchaCode?: string
}

export class LoginError extends Error {
  captchaRequired: boolean
  constructor(message: string, captchaRequired: boolean) {
    super(message)
    this.captchaRequired = captchaRequired
  }
}

export function useAuth() {
  const user = useState<AuthUser | null>('rsdp-auth-user', () => null)
  const storageScope = computed(() => authEnabled ? user.value?.userId || 'anonymous' : 'local-dev')
  const isDataEntry = computed(() => user.value?.role === 'DATA_ENTRY')
  const workspace = useWorkspaceStore()
  const canCreateProject = computed(() => {
    if (!authEnabled) return true
    const actor = user.value
    if (!actor || actor.factorySales) return false
    if (actor.role === 'DEALER') return actor.workspaceType !== 'FACTORY'
    return actor.role === 'USER' && actor.workspaceType === 'DEALER' && workspace.projects.some(project =>
      project.canAddMembers === true && project.leader?.userId === actor.userId && !project.leader.factorySales)
  })

  async function login(username: string, password: string, options: LoginOptions = {}): Promise<AuthUser> {
    try {
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        body: { username, password, rememberMe: !!options.rememberMe, captchaCode: options.captchaCode || undefined },
        credentials: 'include',
      })
      if (response.code !== 200) throw new Error(response.message || '登录失败')
      user.value = response.data
      return response.data
    } catch (cause: any) {
      if (cause instanceof LoginError) throw cause
      throw new LoginError(cause?.data?.message || cause?.message || '登录失败', !!cause?.data?.data?.captchaRequired)
    }
  }

  async function me(): Promise<AuthUser | null> {
    try {
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/me`, { credentials: 'include' })
      user.value = response.code === 200 ? response.data : null
      return user.value
    } catch {
      user.value = null
      return null
    }
  }

  async function logout(): Promise<void> {
    try {
      await $fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' })
    } finally {
      user.value = null
    }
  }

  return { login, me, logout, user, storageScope, canCreateProject, isDataEntry }
}
