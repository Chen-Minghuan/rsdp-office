import type { ProjectReferenceImage } from '~/types/workspace'

/** 楼层参考图整体替换保存：按项目/楼层串行，仅最后一次响应生效，成功后回写工作区缓存。 */
export function useFloorReferenceSaver() {
  const workspace = useWorkspaceStore()
  const api = useWorkspaceApi()
  const savingKeys = reactive(new Set<string>())
  const errors = reactive(new Map<string, string>())
  const seqs = new Map<string, number>()
  const keyOf = (projectId: string, floorId: string) => `${projectId}/${floorId}`

  function isSaving(projectId: string, floorId: string) {
    return savingKeys.has(keyOf(projectId, floorId))
  }

  function errorFor(projectId: string, floorId: string) {
    return errors.get(keyOf(projectId, floorId)) ?? ''
  }

  async function saveFloorReferences(projectId: string, floorId: string, images: ProjectReferenceImage[]) {
    if (!projectId || !floorId) return false
    const key = keyOf(projectId, floorId)
    if (savingKeys.has(key)) return false
    const seq = (seqs.get(key) ?? 0) + 1
    seqs.set(key, seq)
    errors.delete(key)
    savingKeys.add(key)
    try {
      const floor = await api.updateFloorReferences(projectId, floorId, images)
      if (seqs.get(key) !== seq) return false
      const target = workspace.projects
        .find(project => project.projectId === projectId)?.floors
        .find(item => item.floorId === floorId)
      if (target) target.referenceImages = floor.referenceImages
      return true
    } catch (cause) {
      if (seqs.get(key) !== seq) return false
      errors.set(key, cause instanceof Error ? cause.message : '楼层参考图保存失败')
      return false
    } finally {
      savingKeys.delete(key)
    }
  }

  return { isSaving, errorFor, saveFloorReferences }
}
