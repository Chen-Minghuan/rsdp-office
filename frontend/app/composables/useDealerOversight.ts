import { authEnabled } from '~/composables/useAuth'
import type { ProjectStatus } from '~/types/workspace'
import { apiBase } from '~/utils/apiBase'

export interface DealerOverview {
  workspaceId: string
  name: string
  ownerDisplayName: string
  ownerUsername: string
  ownerStatus: string
  employeeCount: number
  activeEmployeeCount: number
  teamCount: number
  salespersonCount: number
  projectCount: number
  designingCount: number
  deliveringCount: number
  completedCount: number
}

interface Account {
  userId: string
  username: string
  displayName: string
  status: string
}

interface DealerDetail {
  overview: DealerOverview
  employees: Account[]
  teams: { teamId: string; name: string; leaderUserId: string; memberUserIds: string[] }[]
  salespeople: Account[]
  projects: {
    projectId: string
    name: string
    status: ProjectStatus
    updatedAt: string
    leaderUserId?: string | null
    leaderName?: string | null
    memberCount: number
    teamIds: string[]
    floorCount: number
  }[]
  businessEnabled: boolean
  financeEnabled: boolean
}

export interface OversightProjectDetail {
  projectId: string
  members: { userId: string; displayName: string; role: string; factorySales: boolean }[]
  business?: {
    customerRequirements: string
    floors: { name: string; confirmedAt?: string | null }[]
  }
  finance?: {
    quotation?: {
      revision: number
      createdAt: string
      totalAmount: number
      pricingMode: string
      pricingValue: number
      productGrossProfit?: number | null
    } | null
  }
}

// 监管查询独立于项目工作台。切换账号、经销区或项目时立即清空结果并中止旧请求。
function useRead<T>(path: () => string | null) {
  const { user } = useAuth()
  const data = shallowRef<T>()
  const loading = ref(false)
  const error = ref('')
  const refresh = ref(0)
  const adminId = computed(() => authEnabled && user.value?.role === 'ADMIN' ? user.value.userId : '')
  watch([adminId, path, refresh], async ([id, suffix], _, onCleanup) => {
    data.value = undefined
    error.value = ''
    loading.value = !!id && suffix !== null
    if (!id || suffix === null) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    try {
      const response = await $fetch<{ code: number; message: string; data: T }>(
        `${apiBase}/api/v1/office/admin/dealer-oversight${suffix}`, {
          credentials: 'include', cache: 'no-store', retry: 0, signal: controller.signal,
        },
      )
      if (response.code !== 200) throw new Error(response.message || '监管数据暂时无法读取')
      if (!controller.signal.aborted) data.value = response.data
    } catch (cause) {
      if (!controller.signal.aborted) {
        error.value = cause instanceof Error && !('request' in cause) ? cause.message : '监管数据暂时无法读取，请稍后重试'
      }
    } finally {
      if (!controller.signal.aborted) loading.value = false
    }
  }, { immediate: true })
  return { data, loading, error, reload: () => { refresh.value++ } }
}

export function useDealerOversight() {
  const workspaceId = ref('')
  const projectId = ref('')
  const list = useRead<DealerOverview[]>(() => '')
  const areaPath = () => workspaceId.value ? `/${encodeURIComponent(workspaceId.value)}` : null
  const area = useRead<DealerDetail>(areaPath)
  const project = useRead<OversightProjectDetail>(() => area.data.value?.overview.workspaceId === workspaceId.value && projectId.value
    ? `${areaPath()}/projects/${encodeURIComponent(projectId.value)}` : null)
  // 经销商可能在监管页打开期间撤回授权，按项目接口最新返回的范围同步页头。
  watch(project.data, result => {
    const current = area.data.value
    if (!result || !current || result.projectId !== projectId.value || current.overview.workspaceId !== workspaceId.value) return
    area.data.value = { ...current, businessEnabled: !!result.business, financeEnabled: !!result.finance }
  })
  return { workspaceId, projectId, list, area, project }
}
