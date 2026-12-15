/**
 * 项目参考图的前端本地缓存：以项目 ID 为键保存在 IndexedDB 中。
 * 每个项目仅保留一张参考图，未上传时由页面回退到默认参考图。
 */
const DB_NAME = 'rsdp-office-project-reference-images'
const DB_STORE = 'projectReferenceImages'
const DB_VERSION = 1

function openProjectReferenceImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持本地图片存储'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'projectId' })
      }
    }
  })
}

async function withProjectReferenceImageDb<T>(action: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openProjectReferenceImageDb()
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

export async function persistProjectReferenceImage(projectId: string, file: File): Promise<void> {
  await withProjectReferenceImageDb(db => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite')
    tx.objectStore(DB_STORE).put({
      projectId,
      name: file.name,
      type: file.type,
      size: file.size,
      blob: file,
      updatedAt: Date.now(),
    })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  }))
}

export async function loadProjectReferenceImage(projectId: string): Promise<Blob | null> {
  if (typeof indexedDB === 'undefined' || !projectId) return null
  try {
    return await withProjectReferenceImageDb(db => new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly')
      const request = tx.objectStore(DB_STORE).get(projectId)
      request.onsuccess = () => {
        const record = request.result
        resolve(record?.blob instanceof Blob ? record.blob : null)
      }
      request.onerror = () => reject(request.error)
    }))
  } catch (error) {
    console.warn('读取项目参考图失败', error)
    return null
  }
}
