import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

const cache = new Map()
async function load(path) {
  if (cache.has(path.href)) return cache.get(path.href)
  let source = stripTypeScriptTypes(await readFile(path, 'utf8'))
  for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
    const spec = match[1]
    if (!spec.startsWith('.')) continue
    const resolved = new URL(spec + (spec.endsWith('.ts') ? '' : '.ts'), path)
    source = source.replaceAll(`'${spec}'`, `'${await load(resolved)}'`)
  }
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(path.href, url)
  return url
}

const { localCanvasHasUnsyncedChanges, shouldAdoptRemoteCanvas } = await import(
  await load(new URL('../app/utils/canvasCacheSync.ts', import.meta.url)))

const base = {
  localRevision: 5,
  localSavedRevision: 5,
  localSchemeToken: 'tok',
  remoteRevision: 6,
  remoteSchemeToken: 'tok',
  remoteObjects: [],
}

// 已同步的本地缓存应被服务器上的新版本更新（即使图纸 ID 已变化）。
assert.equal(shouldAdoptRemoteCanvas(base), true, '已同步缓存可采纳更高修订的远端画布')
assert.equal(shouldAdoptRemoteCanvas({ ...base, remoteRevision: 5 }), true, '同修订且本地干净时按原规则采纳远端')
assert.equal(shouldAdoptRemoteCanvas({ ...base, remoteRevision: 5, remoteSchemeToken: 'tok-2' }), true, '方案令牌变化且本地干净时采纳远端')
assert.equal(shouldAdoptRemoteCanvas({ ...base, remoteObjects: null }), false, '远端画布对象无效时不采纳')
assert.equal(shouldAdoptRemoteCanvas({ ...base, remoteRevision: undefined }), false, '远端修订无效时不采纳')

// 本地存在尚未被服务端确认的草稿时，即使远端修订相同或更高也不能覆盖。
assert.equal(localCanvasHasUnsyncedChanges(6, 5, 6), true)
assert.equal(shouldAdoptRemoteCanvas({ ...base, localRevision: 6, localSavedRevision: 5, remoteRevision: 6 }), false, '未同步草稿在远端同修订时受保护')
assert.equal(shouldAdoptRemoteCanvas({ ...base, localRevision: 6, localSavedRevision: 5, remoteRevision: 8 }), false, '未同步草稿在远端更高修订时仍受保护')
assert.equal(shouldAdoptRemoteCanvas({ ...base, localRevision: 6, localSavedRevision: 5, remoteSchemeToken: 'tok-2' }), false, '未同步草稿不被新方案令牌覆盖')

// 本地修订领先远端（包括旧缓存缺少确认修订号）时仍保护本地画布。
assert.equal(localCanvasHasUnsyncedChanges(6, 6, 5), true)
assert.equal(shouldAdoptRemoteCanvas({ ...base, localRevision: 6, localSavedRevision: 6, remoteRevision: 5 }), false, '上传待同步等本地领先场景保留本地')
assert.equal(shouldAdoptRemoteCanvas({ ...base, localRevision: 6, localSavedRevision: undefined, remoteRevision: 5 }), false, '缺少确认修订号的旧缓存仍按修订领先保护本地')

console.log('canvas cache sync tests passed')
