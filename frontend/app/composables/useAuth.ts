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

const AUTH_SESSION_STORAGE_KEY = 'rsdp-auth-session-changed'
let authSessionChannel: BroadcastChannel | null | undefined

function useAuthSessionChannel() {
  if (!import.meta.client || authSessionChannel !== undefined) return authSessionChannel
  authSessionChannel = null
  const route = useRouter().currentRoute
  const reloadForSessionChange = () => {
    if (route.value.name === 'login') return
    // Cookie 由所有标签页共享。旧页面必须重新鉴权，否则后续 200 响应
    // 会以新账号身份返回，却仍被旧页面当成原账号的数据和写操作。
    window.location.reload()
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) reloadForSessionChange()
  })
  if (typeof window.BroadcastChannel === 'function') {
    try {
      const channel = new BroadcastChannel('rsdp-auth-session')
      channel.addEventListener('message', event => {
        if (event.data?.type === 'session-changed') reloadForSessionChange()
      })
      authSessionChannel = channel
    } catch {
      // 受限 WebView 可能暴露 API 但拒绝创建实例，继续使用 storage 降级。
    }
  }
  if (!authSessionChannel) {
    window.addEventListener('storage', event => {
      if (event.key === AUTH_SESSION_STORAGE_KEY && event.newValue) reloadForSessionChange()
    })
  }
  return authSessionChannel
}

function publishAuthSessionChange(channel: BroadcastChannel | null | undefined) {
  if (!import.meta.client) return
  if (channel) {
    channel.postMessage({ type: 'session-changed' })
    return
  }
  try {
    // 只写无身份信息的事件标记；其他标签页收到后自行重新调用 /auth/me。
    localStorage.setItem(AUTH_SESSION_STORAGE_KEY, `${Date.now()}:${Math.random()}`)
  } catch {
    // 禁用 storage 时保留当前标签页登录/退出能力。
  }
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
      publishAuthSessionChange(sessionChannel)
      return response.data
    } catch (cause: any) {
      if (cause instanceof LoginError) throw cause
      throw new LoginError(cause?.data?.message || cause?.message || '登录失败', !!cause?.data?.data?.captchaRequired)
    }
  }

  async function me(): Promise<AuthUser | null> {
    try {
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/me`, { credentials: 'include', retry: 0 })
      if (response.code === 200 && response.data) updateSession(response.data)
      else if (response.code === 401) updateSession(null)
      // 网络故障、5xx 或临时异常响应不等于用户退出，保留已有会话供重试。
      return user.value
    } catch (cause: any) {
      const denied = [cause?.statusCode, cause?.status, cause?.data?.code].some(code => code === 401)
      if (denied) updateSession(null)
      return user.value
    }
  }

  async function logout(): Promise<void> {
    try {
      await $fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' })
    } finally {
      updateSession(null, true)
      publishAuthSessionChange(sessionChannel)
    }
  }

  return { login, me, logout, user, sessionGeneration, updateSession, storageScope, canCreateProject }
}
