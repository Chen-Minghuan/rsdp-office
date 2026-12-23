export interface RemoteCanvasAdoptionInput {
  localRevision: number
  localSavedRevision: number
  localSchemeToken: string | null | undefined
  remoteRevision: number | null | undefined
  remoteSchemeToken: string | null | undefined
  remoteObjects: unknown
}

/** 本地修订尚未被服务端确认，或本地修订领先远端时，视为未同步草稿。 */
export function localCanvasHasUnsyncedChanges(
  localRevision: number,
  localSavedRevision: number,
  remoteRevision?: number | null,
): boolean {
  if (!Number.isFinite(localRevision)) return false
  if (Number.isFinite(localSavedRevision) && localRevision > localSavedRevision) return true
  if (Number.isFinite(remoteRevision) && localRevision > Number(remoteRevision)) return true
  return false
}

/** 仅在远端画布有效、本地没有未同步改动时，才允许用远端版本更新本地缓存。 */
export function shouldAdoptRemoteCanvas(input: RemoteCanvasAdoptionInput): boolean {
  if (!Array.isArray(input.remoteObjects) || !Number.isFinite(input.remoteRevision)) return false
  const remoteRevision = Number(input.remoteRevision)
  if (localCanvasHasUnsyncedChanges(input.localRevision, input.localSavedRevision, remoteRevision)) return false
  const schemeChanged = (input.remoteSchemeToken ?? null) !== (input.localSchemeToken ?? null)
  return schemeChanged || remoteRevision >= input.localRevision
}
