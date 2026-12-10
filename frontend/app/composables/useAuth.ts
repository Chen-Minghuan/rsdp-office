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

let authSessionChannel: BroadcastChannel | null | undefined

function useAuthSessionChannel() {
  if (!import.meta.client || authSessionChannel !== undefined) return authSessionChannel
  if (!('BroadcastChannel' in window)) {
    authSessionChannel = null
    return null
  }
  const route = useRouter().currentRoute
  const channel = new BroadcastChannel('rsdp-auth-session')
  channel.addEventListener('message', event => {
    if (event.data?.type !== 'session-changed' || route.value.name === 'login') return
    // Cookie 由所有标签页共享。旧标签页必须重新鉴权，否则后续 200 响应
    // 会以新账号身份返回，却仍被旧页面当成原账号的数据和写操作。
    window.location.reload()
  })
  authSessionChannel = channel
  return channel
}

export function useAuth() {
  const sessionChannel = useAuthSessionChannel()
  const user = useState<AuthUser | null>('rsdp-auth-user', () => null)
  const sessionGeneration = useState('rsdp-auth-session-generation', () => 0)
  const storageScope = computed(() => authEnabled ? user.value?.userId || 'anonymous' : 'local-dev')
  const canCreateProject = computed(() => !authEnabled || user.value?.role === 'DEALER')

  function updateSession(next: AuthUser | null, force = false) {
    if (force || user.value?.userId !== next?.userId) sessionGeneration.value++
    user.value = next
  }

  async function login(username: string, password: string, options: LoginOptions = {}): Promise<AuthUser> {
    try {
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        body: { username, password, rememberMe: !!options.rememberMe, captchaCode: options.captchaCode || undefined },
        credentials: 'include',
      })
      if (response.code !== 200) throw new Error(response.message || '登录失败')
      updateSession(response.data, true)
      sessionChannel?.postMessage({ type: 'session-changed' })
      return response.data
    } catch (cause: any) {
      if (cause instanceof LoginError) throw cause
      throw new LoginError(cause?.data?.message || cause?.message || '登录失败', !!cause?.data?.data?.captchaRequired)
    }
  }

  async function me(): Promise<AuthUser | null> {
    try {
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/me`, { credentials: 'include' })
      updateSession(response.code === 200 ? response.data : null)
      return user.value
    } catch {
      updateSession(null)
      return null
    }
  }

  async function logout(): Promise<void> {
    try {
      await $fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' })
    } finally {
      updateSession(null, true)
      sessionChannel?.postMessage({ type: 'session-changed' })
    }
  }

  return { login, me, logout, user, sessionGeneration, updateSession, storageScope, canCreateProject }
}
