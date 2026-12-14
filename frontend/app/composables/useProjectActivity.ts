import { authEnabled } from '~/composables/useAuth'
import { apiBase } from '~/utils/apiBase'

export const projectActivityTypes = {
  PROJECT_CREATED: '项目创建',
  STATUS_CHANGED: '阶段变更',
  MEMBERS_ADDED: '添加成员',
  MEMBERS_REMOVED: '移除成员',
  LEADER_CHANGED: '负责人变更',
  RECOGNITION_COMPLETED: '图纸识别完成',
  PROPOSAL_CONFIRMED: '方案已确认',
  PROPOSAL_INVALIDATED: '方案待重新确认',
  QUOTATION_CONFIRMED: '报价已确认',
} as const

export type ProjectActivityType = keyof typeof projectActivityTypes

export interface ProjectActivityItem {
  id: number
  projectId: string
  projectName: string
  type: ProjectActivityType
  actorName: string | null
  floorId: string | null
  floorName: string | null
  detail: string | null
  occurredAt: string
}

interface Filters {
  workspaceId?: string
  projectId?: string
  type?: ProjectActivityType
  from?: string
  to?: string
  allDates?: boolean
  limit?: number
}

export function useProjectActivityVersion() {
  return useState('office-project-activity-version', () => 0)
}

export function useProjectActivity(filters: () => Filters | null) {
  const auth = useAuth()
  const version = useProjectActivityVersion()
  const items = shallowRef<ProjectActivityItem[]>([])
  const nextCursor = ref<string | null>(null)
  const loading = ref(false)
  const error = ref('')
  let pending: AbortController | undefined
  const scope = computed(() => authEnabled ? auth.user.value?.userId : 'development')

  async function load(reset: boolean) {
    pending?.abort()
    if (reset) {
      items.value = []
      nextCursor.value = null
    }
    error.value = ''
    const query = filters()
    const cursor = nextCursor.value
    if (!scope.value || !query || (!reset && !cursor)) {
      loading.value = false
      return
    }
    const request = new AbortController()
    pending = request
    loading.value = true
    try {
      const response = await $fetch<{ code: number, data: { items: ProjectActivityItem[], nextCursor: string | null } }>(
        apiBase + '/api/v1/office/project-activity', {
          query: { ...query, before: cursor || undefined },
          credentials: 'include',
          signal: request.signal,
          cache: 'no-store',
          retry: 0,
        },
      )
      if (request.signal.aborted) return
      if (response.code !== 200 || !response.data?.items) throw new Error('无法读取项目动态')
      items.value = [...items.value, ...response.data.items]
      nextCursor.value = response.data.nextCursor
    }
    catch {
      if (!request.signal.aborted) error.value = '暂时无法读取项目动态'
    }
    finally {
      if (!request.signal.aborted) loading.value = false
    }
  }

  onMounted(() => {
    watch([scope, () => JSON.stringify(filters()), version], () => void load(true), { immediate: true, flush: 'sync' })
  })
  onScopeDispose(() => pending?.abort())
  return { items, loading, error, nextCursor, reload: () => void load(true), more: () => void load(false) }
}
