import type { LayoutReferenceEditing, LayoutReferenceMark, LayoutReferenceSpaceContext } from '~/types/layoutPlanning'

/** 识别任务按 空间+图纸版本 键隔离，支持多空间并发。 */
export function layoutReferenceTaskKey(zoneId: string, analysisId: string, revision: number): string {
  return `${zoneId}:${analysisId}:${revision}`
}

/** 重新识别时保留人工确认的标记，并丢弃与人工标记近似重合的机器建议。 */
export function mergeRecognizedMarks(current: LayoutReferenceMark[], detected: LayoutReferenceMark[]): LayoutReferenceMark[] {
  const manual = current.filter(mark => mark.confidence === 'manual')
  const fresh = detected.filter(mark => !manual.some(item => item.categoryId === mark.categoryId
    && Math.hypot(item.x + item.width / 2 - mark.x - mark.width / 2, item.y + item.depth / 2 - mark.y - mark.depth / 2) < 0.04))
  return [...manual, ...fresh]
}

/** 区域排版签名：识别启动时记录，结果到达时比对，防止旧结果覆盖飞行期间的新排版。 */
export function furnitureLayoutSignature(items: Array<{ id: string }>): string {
  return items.map(item => item.id).sort().join('|')
}

/** 深拷贝编辑快照：存入任务记录或恢复面板时使用，选中态与放置态不随快照保留。 */
export function cloneReferenceEditing(editing: LayoutReferenceEditing): LayoutReferenceEditing {
  return {
    zoneId: editing.zoneId,
    crop: editing.crop ? { ...editing.crop } : null,
    marks: editing.marks.map(mark => ({ ...mark })),
    selected: null,
    placement: null,
  }
}

/**
 * 识别提示用的实际尺度：裁图宽深始终使用世界毫米；房间宽深/面积为扣除障碍后的展示值。
 * 房间任一项缺失时只返回裁图两项，由后端保留比例、省略房间描述。
 */
export function referenceSpaceContext(
  crop: { w: number; h: number } | null,
  measurements: { width: number | null; depth: number | null; area: number | null },
): LayoutReferenceSpaceContext | null {
  if (!crop || !Number.isFinite(crop.w) || !Number.isFinite(crop.h) || crop.w <= 0 || crop.h <= 0) return null
  const context: LayoutReferenceSpaceContext = { cropWidthMm: crop.w, cropDepthMm: crop.h }
  const { width, depth, area } = measurements
  if (width == null || depth == null || area == null
    || !Number.isFinite(width) || !Number.isFinite(depth) || !Number.isFinite(area)
    || width <= 0 || depth <= 0 || area <= 0) return context
  return { ...context, roomWidthMm: width, roomDepthMm: depth, roomAreaM2: area }
}
