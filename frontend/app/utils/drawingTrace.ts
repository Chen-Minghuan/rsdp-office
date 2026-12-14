import type { FloorPlanAnalysisResponse, FloorPlanDrawingBounds } from '~/types/floorPlan'
import type { ProjectFile } from '~/types/office'
import { drawingMatchesPlan } from '~/utils/drawingContext'

export const MAX_TRACE_DATA_URL_LENGTH = 600_000
const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const FLOOR_PLAN_ASSET = /^(?:\/office)?(\/uploads\/floor-plan\/[a-z0-9_-]+\.(?:png|jpe?g|webp))$/i

export function tracePreviewUrl(url: string): string | null {
  if (url.startsWith('data:')) return url.length <= MAX_TRACE_DATA_URL_LENGTH && RASTER_DATA_URL.test(url) ? url : null
  try {
    const parsed = new URL(url, 'http://localhost')
    if (!['http:', 'https:'].includes(parsed.protocol)) return null
    return parsed.pathname.match(FLOOR_PLAN_ASSET)?.[1] || null
  } catch { return null }
}

export function validTraceBounds(bounds?: FloorPlanDrawingBounds | null): bounds is FloorPlanDrawingBounds {
  return !!bounds && [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)
    && Number.isFinite(bounds.maxX - bounds.minX) && Number.isFinite(bounds.maxY - bounds.minY)
    && bounds.minX < bounds.maxX && bounds.minY < bounds.maxY
}

function sameBounds(first: FloorPlanDrawingBounds, second?: FloorPlanDrawingBounds | null) {
  return !!second && first.minX === second.minX && first.minY === second.minY
    && first.maxX === second.maxX && first.maxY === second.maxY
}

/** The image and its coordinate frame must both belong to the current upload. */
export function traceSourceMatches(file: ProjectFile, plan: FloorPlanAnalysisResponse | null | undefined,
                                   bounds: FloorPlanDrawingBounds, url: string) {
  if (!plan || !drawingMatchesPlan(file, plan)
    || (file.drawingId && plan.sourceDrawingId && file.drawingId !== plan.sourceDrawingId)) return false
  const persisted = tracePreviewUrl(plan.previewUrl || plan.referenceImageUrl || plan.imageUrl || '')
  return !!persisted && persisted === tracePreviewUrl(url) && sameBounds(bounds, plan.previewBounds || plan.drawingBounds)
}

export function canKeepTraceGeometry(file: ProjectFile, currentPlan: FloorPlanAnalysisResponse | null,
                                     sourcePlan: FloorPlanAnalysisResponse | null | undefined,
                                     bounds: FloorPlanDrawingBounds, url: string) {
  return !!currentPlan && !!sourcePlan && currentPlan.analysisId === sourcePlan.analysisId
    && (currentPlan.analysisRevision ?? 1) === (sourcePlan.analysisRevision ?? 1)
    && traceSourceMatches(file, currentPlan, bounds, url) && traceSourceMatches(file, sourcePlan, bounds, url)
}

export function tracePlanForFile(file: ProjectFile | undefined): FloorPlanAnalysisResponse | null {
  const trace = file?.trace
  if (!file?.drawingId || trace?.version !== 1 || typeof trace.id !== 'string' || !trace.id.startsWith('TRACE-')
    || !validTraceBounds(trace.previewBounds) || typeof trace.previewUrl !== 'string' || !tracePreviewUrl(trace.previewUrl)
    || (trace.sourceYAxis !== 'up' && trace.sourceYAxis !== 'down')) return null
  const scale = trace.mmPerSourceUnit
  return {
    analysisId: trace.id, inputMode: 'manual', geometrySource: 'manual_geometry', evidenceKind: 'MANUAL',
    sourceName: file.name, sourceDrawingId: file.drawingId, traceSourceYAxis: trace.sourceYAxis,
    previewUrl: trace.previewUrl, previewBounds: trace.previewBounds, drawingBounds: trace.previewBounds,
    status: 'awaiting_confirm', rooms: [],
    unitResolution: typeof scale === 'number' && Number.isFinite(scale) && scale > 0
      ? { canonicalUnit: 'mm', confirmed: true, mmPerUnit: scale }
      : { canonicalUnit: 'px', confirmed: false },
  }
}
