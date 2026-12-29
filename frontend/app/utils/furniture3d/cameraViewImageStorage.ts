import type { CameraViewSnapshot } from './cameraView'

/** 已确认视角对应的 3D 白模截图；与相机机位分开存储，避免大图占用 localStorage。 */
export interface CameraViewImageRecord {
  id: string
  workspaceId: string
  zoneId: string
  png: Blob
  sceneKey: string
  cameraKey: string
  savedAt: string
}

export interface CameraViewImageExpectation {
  workspaceId: string
  zoneId: string
  sceneKey: string
  camera: CameraViewSnapshot
}

const DB_NAME = 'rsdp-office-camera-view-images'
const DB_STORE = 'views'
const DB_VERSION = 1

export function cameraViewImageStorageId(workspaceId: string, zoneId: string): string {
  return `${encodeURIComponent(workspaceId || 'default')}:${encodeURIComponent(zoneId)}`
}

/** 截图只对同一工作区、同一空间、同一布局和同一机位有效。 */
export function cameraViewImageMatches(
  record: Pick<CameraViewImageRecord, 'workspaceId' | 'zoneId' | 'sceneKey' | 'cameraKey'>,
  expected: CameraViewImageExpectation,
  cameraKey: (snapshot: CameraViewSnapshot) => string,
): boolean {
  return record.workspaceId === (expected.workspaceId || 'default')
    && record.zoneId === expected.zoneId
    && record.sceneKey === expected.sceneKey
    && record.cameraKey === cameraKey(expected.camera)
}

export function pngDataUrlToBlob(dataUrl: string): Blob {
  const prefix = 'data:image/png;base64,'
  if (!dataUrl.startsWith(prefix)) throw new Error('无效的 PNG 视角图')
  const binary = atob(dataUrl.slice(prefix.length))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: 'image/png' })
}

function openCameraViewImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' })
    }
  })
}

async function withCameraViewImageDb<T>(action: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openCameraViewImageDb()
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

export async function saveCameraViewImage(input: {
  workspaceId: string
  zoneId: string
  png: Blob
  sceneKey: string
  cameraKey: string
}): Promise<void> {
  if (!input.zoneId) return
  const workspaceId = input.workspaceId || 'default'
  const record: CameraViewImageRecord = {
    id: cameraViewImageStorageId(workspaceId, input.zoneId),
    workspaceId,
    zoneId: input.zoneId,
    png: input.png,
    sceneKey: input.sceneKey,
    cameraKey: input.cameraKey,
    savedAt: new Date().toISOString(),
  }
  try {
    await withCameraViewImageDb(db => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite')
      tx.objectStore(DB_STORE).put(record)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    }))
  } catch (error) {
    console.warn('保存 3D 视角截图失败', error)
  }
}

export async function loadCameraViewImage(workspaceId: string, zoneId: string): Promise<CameraViewImageRecord | null> {
  if (!zoneId) return null
  try {
    return await withCameraViewImageDb(db => new Promise<CameraViewImageRecord | null>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly')
      const request = tx.objectStore(DB_STORE).get(cameraViewImageStorageId(workspaceId, zoneId))
      request.onsuccess = () => resolve(request.result?.png instanceof Blob ? request.result : null)
      request.onerror = () => reject(request.error)
    }))
  } catch (error) {
    console.warn('读取 3D 视角截图失败', error)
    return null
  }
}

export async function deleteCameraViewImage(workspaceId: string, zoneId: string): Promise<void> {
  if (!zoneId) return
  try {
    await withCameraViewImageDb(db => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite')
      tx.objectStore(DB_STORE).delete(cameraViewImageStorageId(workspaceId, zoneId))
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    }))
  } catch (error) {
    console.warn('删除 3D 视角截图失败', error)
  }
}
