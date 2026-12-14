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

const AUTH_SESSION_STORAGE_KEY = 'rsdp-auth-session-changed'
let authSessionChannel: BroadcastChannel | null | undefined
let pendingSessionCheck: Promise<boolean> | undefined

function useAuthSessionChannel(onSessionChange: (reload?: boolean) => void) {
  if (!import.meta.client || !authEnabled || authSessionChannel !== undefined) return authSessionChannel
  authSessionChannel = null
  const route = useRouter().currentRoute
  const reconcileSessionChange = (reload?: boolean) => {
    if (route.value.name !== 'login') onSessionChange(reload)
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) reconcileSessionChange(true)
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

function sameSessionScope(previous: AuthUser | null, next: AuthUser | null) {
  return previous?.userId === next?.userId
    && previous?.role === next?.role
    && previous?.workspaceType === next?.workspaceType
}

export function useAuth() {
  const user = useState<AuthUser | null>('rsdp-auth-user', () => null)
  const sessionGeneration = useState('rsdp-auth-session-generation', () => 0)
  const sessionChangeVersion = useState('rsdp-auth-session-change-version', () => 0)
  const sessionChangePending = useState('rsdp-auth-session-change-pending', () => false)
  const sessionLookupVersion = useState('rsdp-auth-session-lookup-version', () => 0)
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
  const sessionChannel = useAuthSessionChannel(reconcileSessionChange)

  function updateSession(next: AuthUser | null, force = false) {
    const changed = !sameSessionScope(user.value, next)
    if (force || changed) sessionGeneration.value++
    user.value = next
    return changed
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
      const response = await $fetch<ApiResponse<AuthUser>>(`${API_BASE}/api/auth/me`, {
        credentials: 'include', retry: 0, timeout: 7000,
      })
      if (response.code === 200 && response.data) return { confirmed: true, user: response.data }
      if (response.code === 401) return { confirmed: true, user: null }
    } catch (cause: any) {
      const denied = [cause?.statusCode, cause?.status, cause?.data?.code].some(code => code === 401)
      if (denied) return { confirmed: true, user: null }
    }
    // 网络故障、5xx 或临时异常响应不等于用户退出。
    return { confirmed: false, user: null }
  }

  async function checkSession() {
    const generation = sessionGeneration.value
    const version = sessionChangeVersion.value
    const lookup = ++sessionLookupVersion.value
    const result = await fetchSession()
    return { ...result, isCurrent: () => generation === sessionGeneration.value
      && version === sessionChangeVersion.value && lookup === sessionLookupVersion.value }
  }

  async function me(): Promise<AuthUser | null> {
    if (sessionChangePending.value) return user.value
    const result = await checkSession()
    if (result.confirmed && result.isCurrent()) updateSession(result.user)
    return user.value
  }

  function reconcileSessionChange(reload = false) {
    sessionChangeVersion.value++
    if (reload) {
      pendingSessionCheck = undefined
      sessionChangePending.value = true
      window.location.reload()
      return
    }

    // 共享 Cookie 可能已经换号。确认同一账号前继续保留草稿，但暂停发送写请求。
    const previousUser = user.value
    pendingSessionCheck = checkSession().then(result => {
      if (!result.isCurrent()) return false
      if (result.confirmed && result.user && sameSessionScope(previousUser, result.user)) {
        updateSession(result.user)
        sessionChangePending.value = false
        return true
      }
      window.location.reload()
      return false
    })
    sessionChangePending.value = true
  }

  async function waitForSessionChange() {
    while (sessionChangePending.value && pendingSessionCheck) {
      const check = pendingSessionCheck
      const confirmed = await check
      if (pendingSessionCheck === check) return confirmed && !sessionChangePending.value
    }
    return !sessionChangePending.value
  }

  async function logout(): Promise<void> {
    try {
      await $fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' })
    } finally {
      updateSession(null, true)
      publishAuthSessionChange(sessionChannel)
    }
  }

  return {
    login, me, logout, user, sessionGeneration, sessionChangeVersion, sessionChangePending,
    waitForSessionChange, checkSession, updateSession, storageScope, canCreateProject, isDataEntry,
  }
}
