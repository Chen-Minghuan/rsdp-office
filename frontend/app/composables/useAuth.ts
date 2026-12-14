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

function useAuthSessionChannel(onSessionChange: () => Promise<boolean>) {
  if (!import.meta.client || authSessionChannel !== undefined) return authSessionChannel
  authSessionChannel = null
  const route = useRouter().currentRoute
  const reloadPage = () => {
    if (route.value.name !== 'login') window.location.reload()
  }
  const reconcileSessionChange = async () => {
    if (route.value.name === 'login') return
    // Cookie 由所有标签页共享。只有核对后仍是同一账号和权限上下文，
    // 才能保留当前表单；其余情况仍整页刷新，避免跨账号读写。
    if (await onSessionChange()) reloadPage()
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) reloadPage()
  })
  if (typeof window.BroadcastChannel === 'function') {
    try {
      const channel = new BroadcastChannel('rsdp-auth-session')
      channel.addEventListener('message', event => {
        if (event.data?.type === 'session-changed') void reconcileSessionChange()
      })
      authSessionChannel = channel
    } catch {
      // 受限 WebView 可能暴露 API 但拒绝创建实例，继续使用 storage 降级。
    }
  }
  if (!authSessionChannel) {
    window.addEventListener('storage', event => {
      if (event.key === AUTH_SESSION_STORAGE_KEY && event.newValue) void reconcileSessionChange()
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
  const user = useState<AuthUser | null>('rsdp-auth-user', () => null)
  const sessionGeneration = useState('rsdp-auth-session-generation', () => 0)
  const storageScope = computed(() => authEnabled ? user.value?.userId || 'anonymous' : 'local-dev')
  const canCreateProject = computed(() => !authEnabled || user.value?.role === 'DEALER')
  let sessionChangeRequest = 0
  const sessionChannel = useAuthSessionChannel(reconcileSessionChange)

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

  async function fetchSession(): Promise<{ confirmed: boolean, user: AuthUser | null }> {
    try {
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/me`, { credentials: 'include', retry: 0 })
      if (response.code === 200 && response.data) return { confirmed: true, user: response.data }
      if (response.code === 401) return { confirmed: true, user: null }
    } catch (cause: any) {
      const denied = [cause?.statusCode, cause?.status, cause?.data?.code].some(code => code === 401)
      if (denied) return { confirmed: true, user: null }
    }
    // 网络故障、5xx 或临时异常响应不等于用户退出。
    return { confirmed: false, user: null }
  }

  function applySessionResult(result: { confirmed: boolean, user: AuthUser | null }) {
    if (result.confirmed) updateSession(result.user)
  }

  async function me(): Promise<AuthUser | null> {
    const result = await fetchSession()
    applySessionResult(result)
    return user.value
  }

  async function reconcileSessionChange(): Promise<boolean> {
    const previousUser = user.value ? { ...user.value } : null
    const generation = sessionGeneration.value
    const request = ++sessionChangeRequest
    const result = await fetchSession()
    if (request !== sessionChangeRequest) return false
    // 核对期间已有其他鉴权流程改变会话，不能再应用这份过期结果。
    if (generation !== sessionGeneration.value) return true
    applySessionResult(result)
    if (!result.confirmed) return true
    return result.user?.userId !== previousUser?.userId
      || result.user?.role !== previousUser?.role
      || result.user?.workspaceType !== previousUser?.workspaceType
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
