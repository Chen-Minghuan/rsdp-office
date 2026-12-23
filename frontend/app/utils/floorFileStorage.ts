/**
 * 图纸原图的 IndexedDB 共享缓存：库名、版本、建表与索引的唯一入口。
 * 记录键为 `storageScope:floorId:drawingId/name`（旧键无 scope 前缀，保留只读兼容），
 * 上传/恢复/单条删除由楼层图纸上传流程调用，楼层删除时按主键前缀批量清理。
 */
const DB_NAME = 'rsdp-office-files'
const DB_STORE = 'floorFiles'
const BACKUP_STORE = 'floorFileBackups'
const LEGACY_DB_STORE = 'files'
const DB_VERSION = 3

function openFloorFileDb(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, version)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(new Error('图纸缓存升级被其他标签页阻塞，请关闭旧标签页后重试'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      if (blocked) db.close()
      else resolve(db)
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(BACKUP_STORE)) db.createObjectStore(BACKUP_STORE, { keyPath: 'id' })
    }
  })
}

async function withFloorFileDb<T>(action: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openFloorFileDb(DB_VERSION).catch(error => {
    // 已试用带索引版本的浏览器也可以继续读取同一张表。
    if (error?.name === 'VersionError') return openFloorFileDb()
    throw error
  })
  try {
    return await action(db)
  } finally {
    db.close()
  }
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

function runTx(db: IDBDatabase, action: (store: IDBObjectStore) => void, storeName = DB_STORE): Promise<void> {
  const tx = db.transaction(storeName, 'readwrite')
  action(tx.objectStore(storeName))
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

export async function persistFloorFile(file: File, scope: string, floorId: string, drawingId?: string): Promise<void> {
  try {
    await withFloorFileDb(db => runTx(db, store => store.put({
      id: floorFileStorageId(scope, floorId, file.name, drawingId), floorId, storageScope: scope,
      name: file.name, type: file.type, size: file.size, blob: file,
    })))
  } catch (e) {
    console.warn('持久化文件失败', e)
  }
}

export async function loadFloorFile(name: string, scope: string, floorId: string, drawingId?: string): Promise<File | null> {
  try {
    return await withFloorFileDb(async db => {
      const id = floorFileStorageId(scope, floorId, name, drawingId)
      let record = await readFloorFileRecord(db, DB_STORE, id)
      if (!record && drawingId) {
        const backup = await readFloorFileRecord(db, BACKUP_STORE, id)
        if (backup?.blob) return new File([backup.blob], backup.name, { type: backup.type })
      }
      if (!record) {
        record = await readFloorFileRecord(db, DB_STORE, legacyFloorFileStorageId(floorId, name, drawingId))
          || await readFloorFileRecord(db, LEGACY_DB_STORE, name)
      }
      if (!record?.blob) return null
      if (record.id !== id || record.floorId !== floorId || record.storageScope !== scope) {
        await runTx(db, store => store.put({ ...record, id, floorId, storageScope: scope }))
      }
      return new File([record.blob], record.name, { type: record.type })
    })
  } catch (e) {
    console.warn('读取持久化文件失败', e)
    return null
  }
}

export async function deleteFloorFile(name: string, scope: string, floorId: string, drawingId?: string): Promise<void> {
  try {
    await withFloorFileDb(db => runTx(db, store => {
      store.delete(floorFileStorageId(scope, floorId, name, drawingId))
      store.delete(legacyFloorFileStorageId(floorId, name, drawingId))
    }))
  } catch (e) {
    console.warn('删除持久化文件失败', e)
  }
}

/**
 * 覆盖撤销备份：替换图纸时旧原图暂时移出楼层当前文件表（避免当前缓存混入旧图），
 * 覆盖成功后再转回当前文件表供撤销恢复；未覆盖成功时仅在删除楼层时随楼层一起清理。
 */
export async function backupFloorFile(file: File, scope: string, floorId: string, drawingId?: string): Promise<void> {
  await withFloorFileDb(db => runTx(db, store => store.put({
    id: floorFileStorageId(scope, floorId, file.name, drawingId), floorId, storageScope: scope,
    name: file.name, type: file.type, size: file.size, blob: file,
  }), BACKUP_STORE))
}

export async function restoreBackedUpFloorFile(name: string, scope: string, floorId: string, drawingId?: string): Promise<void> {
  try {
    await withFloorFileDb(async db => {
      if (!db.objectStoreNames.contains(BACKUP_STORE)) return
      const id = floorFileStorageId(scope, floorId, name, drawingId)
      const record = await readFloorFileRecord(db, BACKUP_STORE, id)
      if (!record?.blob) return
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([DB_STORE, BACKUP_STORE], 'readwrite')
        tx.objectStore(DB_STORE).put({ ...record, id, floorId, storageScope: scope })
        tx.objectStore(BACKUP_STORE).delete(id)
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
        tx.onerror = () => reject(tx.error)
      })
    })
  } catch (e) {
    console.warn('恢复旧图纸备份失败', e)
  }
}

/** 主键范围涵盖没有 floorId 字段的旧缓存，无需升级数据库或读取 Blob。 */
export async function clearFloorFiles(floorId: string, scope: string): Promise<void> {
  await withFloorFileDb(async db => {
    const stores = [DB_STORE, ...(db.objectStoreNames.contains(BACKUP_STORE) ? [BACKUP_STORE] : [])]
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite')
      for (const storeName of stores) {
        const store = tx.objectStore(storeName)
        for (const prefix of [`${scope}:${floorId}`, floorId]) {
          // ':' 的下一个字符是 ';'，排他的上界覆盖所有以该楼层前缀开头的键。
          store.delete(IDBKeyRange.bound(`${prefix}:`, `${prefix};`, false, true))
        }
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      tx.onerror = () => reject(tx.error)
    })
  })
}
