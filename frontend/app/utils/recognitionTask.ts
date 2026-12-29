import type { ProjectFile } from '~/types/office'

export interface StoredRecognitionTask {
  analysisId: string
  name: string
  size: number
  drawingId?: string
  projectId: string
  pageNumber: number
  source: 'cad' | 'vision'
  autoApply?: boolean
  overwriteZones?: boolean
  requiresConfirmation?: boolean
  confirmationMessage?: string
  confirmationRooms?: Array<{ name: string; locked: boolean }>
  /** 用户确认覆盖时的画布内容指纹；期间远端内容变化时须重新确认。 */
  overwriteBaseline?: string
  /** 用户核对覆盖时读取的项目空间结构版本。 */
  expectedStructureRevision?: number
  previousAnalysisId?: string
  previousAnalysisPageNumber?: number
  /** 覆盖前画布图纸绑定快照，覆盖成功后用于撤销恢复图纸与识别记录。 */
  previousFiles?: ProjectFile[]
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

export function recognitionTaskMatchesDrawing(task: Pick<StoredRecognitionTask, 'drawingId' | 'name' | 'size'>, drawing?: ProjectFile) {
  return !!drawing && !drawing.mock && task.name === drawing.name && task.size === drawing.size
    && (task.drawingId ? task.drawingId === drawing.drawingId : !drawing.drawingId)
}

export function writeRecognitionTask(storageScope: string, task: StoredRecognitionTask) {
  try {
    sessionStorage.setItem(recognitionTaskStorageKey(storageScope, task.projectId), JSON.stringify(task))
  } catch { /* The running view still holds the task in memory. */ }
}
