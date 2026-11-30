import type { LayoutReferenceTask } from '~/stores/layoutReference'

interface RecognitionGateRequest {
  zoneId: string
  zoneName: string
  contextKey: string
  tasks: [string, LayoutReferenceTask][]
  resolve: (proceed: boolean) => void
}

export function useRecognitionGuard() {
  const pending = useState<RecognitionGateRequest | null>('recognition-gate-pending', () => null)
  const taskStore = useLayoutReferenceStore()
  const officeStore = useOfficeStore()
  const contextKey = computed(() => JSON.stringify([
    taskStore.scopeKey, officeStore.workspaceId, officeStore.designZoneId, officeStore.canvasMode, officeStore.canvasRevision,
  ]))

  async function gateFurnitureEdit(zoneId: string): Promise<boolean> {
    taskStore.ensureHydrated()
    if (pending.value) answerGate(false)
    const tasks = taskStore.runningTasksFor(zoneId)
    if (!tasks.length) return true
    const zoneName = officeStore.zones.find(item => item.id === zoneId)?.name || '当前空间'
    const openedFor = contextKey.value
    const proceed = await new Promise<boolean>(resolve => {
      pending.value = { zoneId, zoneName, contextKey: openedFor, tasks, resolve }
    })
    return proceed && contextKey.value === openedFor
  }

  function answerGate(cancelRecognition: boolean) {
    const request = pending.value
    if (!request) return
    pending.value = null
    const stillCurrent = request.contextKey === contextKey.value
    const replacement = stillCurrent && taskStore.runningTasksFor(request.zoneId)
      .some(([key, task]) => !request.tasks.some(([originalKey, original]) => key === originalKey && task === original))
    const proceed = cancelRecognition && stillCurrent && !replacement
    if (proceed) {
      // 同一次识别在用户回答前可能已完成，或被另一轮替换。
      for (const [key, task] of request.tasks) {
        if (taskStore.tasks[key] === task) taskStore.clear(key)
      }
    }
    request.resolve(proceed)
  }

  return { pending, contextKey, gateFurnitureEdit, answerGate }
}
