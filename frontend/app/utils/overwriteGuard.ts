import type { ProjectFile } from '~/types/office'

/**
 * 识别覆盖确认基线：按用户确认时看到的画布内容生成稳定指纹，
 * 重试/刷新后与远端最新画布比对，避免仅凭客户端修订号误删他人保存的内容。
 */
export interface CanvasSnapshotInput {
  objects: unknown[]
  cart: Array<{
    id?: string
    productId?: string
    zoneId?: string | null
    zoneName?: string
    qty?: number
  }>
  files: ProjectFile[]
  blank?: boolean
}

function canonicalValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) return null
    if (typeof value === 'undefined') return null
    return value
  }
  if (Array.isArray(value)) {
    return value.map(item => item === undefined ? null : canonicalValue(item))
  }
  const result: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const item = (value as Record<string, unknown>)[key]
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue
    result[key] = canonicalValue(item)
  }
  return result
}

function stableStringify(value: unknown) {
  return JSON.stringify(canonicalValue(value))
}

/** 两个 32 位 FNV 变体拼成 64 位十六进制，同步可用且对意外内容变化足够敏感。 */
function fingerprintHash(text: string) {
  let first = 0x811c9dc5
  let second = 0x9e3779b9
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    first = Math.imul(first ^ code, 0x01000193)
    second = Math.imul(second ^ code, 0x85ebca6b)
    second = (second << 13) | (second >>> 19)
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`
}

function normalizeObject(object: unknown) {
  if (!object || typeof object !== 'object') return object
  // 复核凭据由服务端维护，不属于用户确认的画布内容。
  if ((object as { kind?: string }).kind !== 'zone') return object
  const { reviewConfirmation: _reviewConfirmation, ...rest } = object as Record<string, unknown>
  return rest
}

export function canvasSnapshotFingerprint(input: CanvasSnapshotInput): string {
  const normalized = {
    blank: !!input.blank,
    files: (input.files ?? []).map(file => ({
      drawingId: file.drawingId ?? '',
      name: file.name ?? '',
      size: file.size ?? 0,
      analysisId: file.analysisId ?? '',
      appliedAnalysisId: file.appliedAnalysisId ?? '',
      analysisPageNumber: file.analysisPageNumber ?? null,
      trace: file.trace ?? null,
      reviewCalibration: file.reviewCalibration ?? null,
      previousDesignDrawing: file.previousDesignDrawing ?? null,
    })),
    cart: (input.cart ?? [])
      .map(item => ({
        id: item.id ?? '',
        productId: item.productId ?? '',
        zoneId: item.zoneId ?? null,
        zoneName: item.zoneName ?? '',
        qty: item.qty ?? 0,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    objects: (input.objects ?? []).map(normalizeObject),
  }
  return `v2:${fingerprintHash(stableStringify(normalized))}`
}
