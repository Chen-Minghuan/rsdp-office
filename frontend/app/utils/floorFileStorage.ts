/**
 * 图纸原图的 IndexedDB 共享缓存：库名、版本、建表与索引的唯一入口。
 * 记录键为 `storageScope:floorId:drawingId/name`（旧键无 scope 前缀，保留只读兼容），
 * 上传/恢复/单条删除由 ProjectDrawingRecognition.vue 调用，楼层删除时按 floorId 索引批量清理。
 */
const DB_NAME = 'rsdp-office-files'
const DB_STORE = 'floorFiles'
const LEGACY_DB_STORE = 'files'
const DB_VERSION = 3
const FLOOR_INDEX = 'floorId'

export function openFloorFileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
    request.onupgradeneeded = () => {
      const db = request.result
      const store = db.objectStoreNames.contains(DB_STORE)
        ? request.transaction!.objectStore(DB_STORE)
        : db.createObjectStore(DB_STORE, { keyPath: 'id' })
      if (!store.indexNames.contains(FLOOR_INDEX)) store.createIndex(FLOOR_INDEX, 'floorId')
    }
  })
}

function floorFileStorageId(scope: string, floorId: string, name: string, drawingId?: string) {
  return `${scope}:${floorId}:${drawingId || name}`
}

function legacyFloorFileStorageId(floorId: string, name: string, drawingId?: string) {
  return `${floorId}:${drawingId || name}`
}

async function readFloorFileRecord(db: IDBDatabase, storeName: string, id: string): Promise<any> {
  if (!db.objectStoreNames.contains(storeName)) return null
  const tx = db.transaction(storeName, 'readonly')
  return await new Promise<any>((resolve, reject) => {
    const req = tx.objectStore(storeName).get(id)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function runTx(db: IDBDatabase, action: (store: IDBObjectStore) => void): Promise<void> {
  const tx = db.transaction(DB_STORE, 'readwrite')
  action(tx.objectStore(DB_STORE))
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function persistFloorFile(file: File, scope: string, floorId: string, drawingId?: string): Promise<void> {
  try {
    const db = await openFloorFileDb()
    await runTx(db, store => store.put({ id: floorFileStorageId(scope, floorId, file.name, drawingId), floorId, storageScope: scope, name: file.name, type: file.type, size: file.size, blob: file }))
  } catch (e) {
    console.warn('持久化文件失败', e)
  }
}

export async function loadFloorFile(name: string, scope: string, floorId: string, drawingId?: string): Promise<File | null> {
  try {
    const db = await openFloorFileDb()
    let record = await readFloorFileRecord(db, DB_STORE, floorFileStorageId(scope, floorId, name, drawingId))
    if (!record) {
      record = await readFloorFileRecord(db, DB_STORE, legacyFloorFileStorageId(floorId, name, drawingId)) || await readFloorFileRecord(db, LEGACY_DB_STORE, name)
      if (record?.blob) {
        await runTx(db, store => store.put({ ...record, id: floorFileStorageId(scope, floorId, name, drawingId), storageScope: scope }))
      }
    }
    if (!record?.blob) return null
    return new File([record.blob], record.name, { type: record.type })
  } catch (e) {
    console.warn('读取持久化文件失败', e)
    return null
  }
}

export async function deleteFloorFile(name: string, scope: string, floorId: string, drawingId?: string): Promise<void> {
  try {
    const db = await openFloorFileDb()
    await runTx(db, store => {
      store.delete(floorFileStorageId(scope, floorId, name, drawingId))
      store.delete(legacyFloorFileStorageId(floorId, name, drawingId))
    })
  } catch (e) {
    console.warn('删除持久化文件失败', e)
  }
}

/** 按 floorId 索引游标删除某楼层的图纸缓存，仅读取该楼层记录，不做全库 getAll。 */
export async function clearFloorFiles(floorId: string, scope: string): Promise<void> {
  const db = await openFloorFileDb()
  try {
    if (!db.objectStoreNames.contains(DB_STORE)) return
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite')
      const request = tx.objectStore(DB_STORE).index(FLOOR_INDEX).openCursor(IDBKeyRange.only(floorId))
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const record = cursor.value as { storageScope?: string }
        // 无 scope 的旧记录视为当前楼层数据一并清理，有 scope 的仅删当前 scope。
        if (!record.storageScope || record.storageScope === scope) cursor.delete()
        cursor.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
