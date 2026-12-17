import type { ProjectReferenceImage } from '~/types/workspace'
import { FLOOR_REFERENCE_MAX } from '~/utils/floorReferences'

// 两个参考图入口共用同一份保存状态与队列：按楼层串行写入，每次操作都基于工作区最新列表计算。
const savingCounts = reactive(new Map<string, number>())
const errors = reactive(new Map<string, string>())
const queues = new Map<string, Promise<unknown>>()
const keyOf = (projectId: string, floorId: string) => `${projectId}/${floorId}`

function markSaving(key: string, delta: number) {
  const next = (savingCounts.get(key) ?? 0) + delta
  if (next <= 0) savingCounts.delete(key)
  else savingCounts.set(key, next)
}

function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  markSaving(key, 1)
  const previous = queues.get(key) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(task)
  const tracked = run.finally(() => {
    markSaving(key, -1)
    if (queues.get(key) === tracked) queues.delete(key)
  })
  queues.set(key, tracked)
  return tracked
}

function sameReferences(left: ProjectReferenceImage[], right: ProjectReferenceImage[]) {
  return left.length === right.length && left.every((image, index) =>
    image.url === right[index]?.url && image.name === right[index]?.name)
}

export function useFloorReferenceSaver() {
  const workspace = useWorkspaceStore()
  const api = useWorkspaceApi()

  function isSaving(projectId: string, floorId: string) {
    return (savingCounts.get(keyOf(projectId, floorId)) ?? 0) > 0
  }

  function errorFor(projectId: string, floorId: string) {
    return errors.get(keyOf(projectId, floorId)) ?? ''
  }

  function floorImages(projectId: string, floorId: string) {
    return workspace.projects
      .find(project => project.projectId === projectId)?.floors
      .find(floor => floor.floorId === floorId) ?? null
  }

  function mutate(
    projectId: string,
    floorId: string,
    change: (current: ProjectReferenceImage[]) => ProjectReferenceImage[] | null,
  ) {
    if (!projectId || !floorId) return Promise.resolve(false)
    const key = keyOf(projectId, floorId)
    return enqueue(key, async () => {
      errors.delete(key)
      const floor = floorImages(projectId, floorId)
      if (!floor) {
        errors.set(key, '当前楼层参考图不可用，请刷新后重试')
        return false
      }
      const current = floor.referenceImages
      const next = change(current)
      if (next === null || sameReferences(current, next)) return true
      if (next.length > FLOOR_REFERENCE_MAX) {
        errors.set(key, `参考图片不能超过 ${FLOOR_REFERENCE_MAX} 张`)
        return false
      }
      try {
        const saved = await api.updateFloorReferences(projectId, floorId, next)
        const target = floorImages(projectId, floorId)
        if (target) target.referenceImages = saved.referenceImages
        return true
      } catch (cause) {
        errors.set(key, cause instanceof Error ? cause.message : '楼层参考图保存失败')
        return false
      }
    })
  }

  function addFloorReferences(projectId: string, floorId: string, added: ProjectReferenceImage[]) {
    const images = added.filter(Boolean)
    return mutate(projectId, floorId, current => images.length ? [...current, ...images] : null)
  }

  function removeFloorReference(projectId: string, floorId: string, url: string) {
    return mutate(projectId, floorId, current => {
      if (!current.some(image => image.url === url)) return null
      return current.filter(image => image.url !== url)
    })
  }

  function keepOnlyFloorReference(projectId: string, floorId: string, url: string) {
    return mutate(projectId, floorId, current => {
      const target = current.find(image => image.url === url)
      return target ? [target] : null
    })
  }

  function saveFloorReferences(projectId: string, floorId: string, images: ProjectReferenceImage[]) {
    return mutate(projectId, floorId, () => [...images])
  }

  return {
    isSaving,
    errorFor,
    addFloorReferences,
    removeFloorReference,
    keepOnlyFloorReference,
    saveFloorReferences,
  }
}
