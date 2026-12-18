export interface StoredRecognitionTask {
  analysisId: string
  name: string
  size: number
  drawingId?: string
  projectId: string
  pageNumber: number
  source: 'cad' | 'vision'
  trackingPaused?: boolean
  autoApply?: boolean
  overwriteZones?: boolean
  /** 用户确认覆盖时的画布内容指纹；期间远端内容变化时须重新确认。 */
  overwriteBaseline?: string
  previousAnalysisId?: string
  previousAnalysisPageNumber?: number
}

export function recognitionTaskStorageKey(storageScope: string, floorId: string) {
  return `rsdp-office-recognition-task-v1:${storageScope}:${floorId}`
}

export function readRecognitionTask(storageScope: string, floorId: string): StoredRecognitionTask | null {
  if (typeof sessionStorage === 'undefined' || !storageScope || !floorId) return null
  try {
    const task = JSON.parse(sessionStorage.getItem(recognitionTaskStorageKey(storageScope, floorId)) || 'null')
    if (!task || typeof task !== 'object' || typeof task.analysisId !== 'string' || !task.analysisId || task.projectId !== floorId) return null
    return task as StoredRecognitionTask
  } catch {
    return null
  }
}

export function clearRecognitionTask(storageScope: string, floorId: string) {
  if (typeof sessionStorage === 'undefined' || !storageScope || !floorId) return
  sessionStorage.removeItem(recognitionTaskStorageKey(storageScope, floorId))
}
