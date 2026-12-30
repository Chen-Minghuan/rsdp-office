import { defineStore } from 'pinia'
import type { LayoutReferenceEditing, LayoutReferenceLegendHint, LayoutReferenceMark, LayoutReferenceSpaceContext } from '~/types/layoutPlanning'
import { cloneReferenceEditing, layoutReferenceTaskKey } from '~/utils/layoutReference'

export interface LayoutReferenceTask {
  zoneId: string
  analysisId: string
  revision: number
  /** 任务启动时所在楼层；识别跨楼层切换后 settle 仍写回该楼层的持久化键。 */
  projectId: string
  userScope: string
  schemeToken: string | null
  status: 'running' | 'done' | 'error'
  /** 识别出的有效标记；消费后全部进入可编辑参考草稿，包括待确认的 low。 */
  marks: LayoutReferenceMark[]
  /** 当前识别状态、失败原因或待确认提示。 */
  message: string
  /** 跨页面保存的参考草稿；识别启动时保存 crop，结果消费后保存用户编辑。 */
  editing: LayoutReferenceEditing
  /** 空间几何、校准与图纸版本签名；恢复结果时必须仍匹配。 */
  sourceSignature: string
  /** 识别启动时区域内已排版家具的签名；结果到达时比对，防止旧结果覆盖飞行期间的新排版。 */
  layoutSignature: string
  replaceExisting?: boolean
  /** running 期间用户显式放弃：不恢复草稿，settle 时丢弃结果。 */
  dismissed: boolean
  /** done 结果已进入参考草稿；后续跨页面只恢复编辑快照，不重复消费原始识别项。 */
  consumed: boolean
  /** 点击开始识别时的时间戳（毫秒），用于跨页面续上实时秒表。 */
  startedAt?: number
  /** 底图读取与裁图准备耗时（毫秒）。 */
  prepareDurationMs?: number
  /** 识别接口调用与后处理耗时（毫秒）。 */
  recognizeDurationMs?: number
  /** 本次端到端总耗时（毫秒）。 */
  durationMs?: number
  updatedAt: number
}

interface LayoutReferenceState {
  tasks: Record<string, LayoutReferenceTask>
  hydratedFor: string
}

/** 进行中的请求持有在模块级，组件卸载不会取消它。 */
const inflight = new Map<string, Promise<void>>()
/** 每次识别的身份令牌：取消后重新识别时，旧请求落地凭令牌丢弃，避免写进新记录（Pinia 状态是代理，不能比对象引用）。 */
const runTokens = new Map<string, symbol>()
const STALE_MS = 24 * 3600 * 1000

function taskScope() {
  return {
    projectId: useWorkspaceStore().currentFloorId || '',
    userScope: useAuth().storageScope.value,
    schemeToken: useOfficeStore().schemeToken,
  }
}

type TaskScope = ReturnType<typeof taskScope>

function scopeKey({ userScope, projectId, schemeToken }: TaskScope) {
  return JSON.stringify([userScope, projectId, schemeToken])
}

function keyFor(scope: TaskScope, zoneId: string, analysisId: string, revision: number) {
  return scopeKey(scope) + layoutReferenceTaskKey(zoneId, analysisId, revision)
}

function storageKeyFor({ projectId, userScope }: Pick<TaskScope, 'projectId' | 'userScope'>) {
  return `rsdp-office-layout-reference-tasks-v1:${userScope}:${projectId}`
}

function readStorageMap(scope: Pick<TaskScope, 'projectId' | 'userScope'>): Record<string, LayoutReferenceTask> {
  const storageKey = storageKeyFor(scope)
  try {
    const parsed = JSON.parse(sessionStorage.getItem(storageKey) || '{}')
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(Object.values(parsed as Record<string, LayoutReferenceTask>).map(record => {
      const task = { ...record, ...scope, schemeToken: record.schemeToken ?? null, consumed: record.consumed ?? false }
      return [keyFor(task, task.zoneId, task.analysisId, task.revision), task]
    }))
  } catch {
    sessionStorage.removeItem(storageKey)
    return {}
  }
}

export const useLayoutReferenceStore = defineStore('layoutReference', {
  state: (): LayoutReferenceState => ({ tasks: {}, hydratedFor: '' }),
  getters: {
    scopeKey: () => scopeKey(taskScope()),
    keyFor: () => (zoneId: string, analysisId: string, revision: number) => keyFor(taskScope(), zoneId, analysisId, revision),
    taskFor(): (zoneId: string, analysisId: string, revision: number) => LayoutReferenceTask | null {
      return (zoneId, analysisId, revision) => this.tasks[this.keyFor(zoneId, analysisId, revision)] || null
    },
    runningTasksFor(): (zoneId: string) => [string, LayoutReferenceTask][] {
      return zoneId => Object.entries(this.tasks).filter(([, task]) =>
        scopeKey(task) === this.scopeKey && task.zoneId === zoneId && task.status === 'running' && !task.dismissed)
    },
  },
  actions: {
    /** 整页刷新后无法继续旧请求，保留记录并提示重试。 */
    ensureHydrated() {
      if (typeof sessionStorage === 'undefined') return
      const { projectId, userScope } = taskScope()
      const storageKey = storageKeyFor({ projectId, userScope })
      if (!projectId || this.hydratedFor === storageKey) return
      this.hydratedFor = storageKey
      const now = Date.now()
      for (const [key, record] of Object.entries(readStorageMap({ projectId, userScope }))) {
        if (this.tasks[key] || record.dismissed || now - record.updatedAt > STALE_MS) continue
        this.tasks[key] = record.status === 'running'
          ? { ...record, status: 'error', message: '识别已中断，请重新识别', updatedAt: now }
          : record
      }
    },
    persistRecord(record: LayoutReferenceTask | null, key: string, scope: TaskScope) {
      if (typeof sessionStorage === 'undefined' || !scope.projectId) return
      const map = readStorageMap(scope)
      if (record) map[key] = record
      else delete map[key]
      if (Object.keys(map).length) sessionStorage.setItem(storageKeyFor(scope), JSON.stringify(map))
      else sessionStorage.removeItem(storageKeyFor(scope))
    },
    /**
     * 识别生命周期完全由 store 持有：组件卸载不中断请求，结果写入记录供参考草稿消费和恢复。
     * 永不 reject——所有失败落到记录里，调用方无需 try/catch。
     */
    runRecognition(params: {
      zoneId: string
      analysisId: string
      revision: number
      upload: Blob
      editing: LayoutReferenceEditing
      sourceSignature: string
      layoutSignature: string
      replaceExisting?: boolean
      isValid: (mark: LayoutReferenceMark) => boolean
      postProcess?: (marks: LayoutReferenceMark[]) => LayoutReferenceMark[]
      hints?: LayoutReferenceLegendHint[]
      spaceContext?: LayoutReferenceSpaceContext
      model?: string
      startedAt?: number
    }): Promise<void> {
      const scope = taskScope()
      const key = keyFor(scope, params.zoneId, params.analysisId, params.revision)
      const existing = inflight.get(key)
      // 已放弃的旧请求仍在飞行时不复用：允许取消后立即重新识别，旧结果落地时按记录身份丢弃。
      if (existing && this.tasks[key] && !this.tasks[key].dismissed) return existing
      this.ensureHydrated()
      const clickStartedAt = params.startedAt ?? Date.now()
      const record: LayoutReferenceTask = {
        zoneId: params.zoneId,
        analysisId: params.analysisId,
        revision: params.revision,
        ...scope,
        status: 'running',
        marks: [],
        message: '',
        editing: cloneReferenceEditing(params.editing),
        sourceSignature: params.sourceSignature,
        layoutSignature: params.layoutSignature,
        replaceExisting: params.replaceExisting,
        dismissed: false,
        consumed: false,
        startedAt: clickStartedAt,
        updatedAt: Date.now(),
      }
      this.tasks[key] = record
      this.persistRecord(record, key, record)
      const token = Symbol(key)
      runTokens.set(key, token)
      const promise = (async () => {
        const apiStartedAt = Date.now()
        try {
          const detected = await useOfficeApi().recognizeLayoutReference(params.upload, params.analysisId, params.revision, params.hints, params.spaceContext, params.model)
          const filtered = detected.filter(params.isValid)
          const valid = params.postProcess ? params.postProcess(filtered) : filtered
          const finishedAt = Date.now()
          const prepareDurationMs = Math.max(0, apiStartedAt - clickStartedAt)
          const recognizeDurationMs = Math.max(0, finishedAt - apiStartedAt)
          const durationMs = Math.max(0, finishedAt - clickStartedAt)
          const current = this.tasks[key]
          if (!current || runTokens.get(key) !== token) return
          if (current.dismissed) { this.clear(key); return }
          current.status = 'done'
          current.marks = valid
          current.prepareDurationMs = prepareDurationMs
          current.recognizeDurationMs = recognizeDurationMs
          current.durationMs = durationMs
          const totalText = `${(durationMs / 1000).toFixed(1)} 秒`
          const prepareText = `${(prepareDurationMs / 1000).toFixed(1)} 秒`
          const recognizeText = `${(recognizeDurationMs / 1000).toFixed(1)} 秒`
          current.message = valid.length
            ? `总耗时 ${totalText}：准备 ${prepareText} + 识别 ${recognizeText}`
            : `裁图中未识别到可靠家具（总耗时 ${totalText}）`
          current.updatedAt = Date.now()
          this.persistRecord(current, key, current)
        } catch (error) {
          const finishedAt = Date.now()
          const durationMs = Math.max(0, finishedAt - clickStartedAt)
          const current = this.tasks[key]
          if (!current || runTokens.get(key) !== token) return
          if (current.dismissed) { this.clear(key); return }
          current.status = 'error'
          current.prepareDurationMs = Math.max(0, apiStartedAt - clickStartedAt)
          current.recognizeDurationMs = Math.max(0, finishedAt - apiStartedAt)
          current.durationMs = durationMs
          const baseMessage = error instanceof Error ? error.message : '识别失败，请重试'
          current.message = `${baseMessage}（已耗时 ${(durationMs / 1000).toFixed(1)} 秒）`
          current.updatedAt = Date.now()
          this.persistRecord(current, key, current)
        } finally {
          if (inflight.get(key) === promise) inflight.delete(key)
          if (runTokens.get(key) === token) runTokens.delete(key)
        }
      })()
      inflight.set(key, promise)
      return promise
    },
    /**
     * 将当前参考草稿同步进任务快照，供跨页面恢复。刻意不更新 updatedAt：
     * updatedAt 是结果消费/恢复 watch 的信号，编辑同步不能触发重新打开或重复消费。
     */
    syncEditing(key: string, editing: LayoutReferenceEditing) {
      const record = this.tasks[key]
      if (!record || record.dismissed) return
      record.editing = cloneReferenceEditing(editing)
      this.persistRecord(record, key, record)
    },
    consume(key: string) {
      const record = this.tasks[key]
      if (!record) return
      record.consumed = true
      record.updatedAt = Date.now()
      this.persistRecord(record, key, record)
    },
    dismiss(key: string) {
      const record = this.tasks[key]
      if (!record || record.status !== 'running') return
      record.dismissed = true
      record.updatedAt = Date.now()
      this.persistRecord(record, key, record)
    },
    clear(key: string) {
      const task = this.tasks[key]
      if (!task) return
      delete this.tasks[key]
      this.persistRecord(null, key, task)
    },
  },
})
