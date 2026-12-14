import type {
  FloorPlanAnalysisResponse,
  FloorPlanAnalyzeResponse,
  FloorPlanConfirmRequest,
} from '~/types/floorPlan'
import { requestOfficeApi } from '~/composables/useOfficeApi'

export function useFloorPlanApi() {
  async function analyzeFloorPlan(params: {
    image?: File
    cad?: File
    hint?: string
    floorId: string
    sourceName?: string
    pageNumber?: number
  }): Promise<FloorPlanAnalyzeResponse> {
    const formData = new FormData()
    if (params.image) formData.append('image', params.image)
    if (params.cad) formData.append('cad', params.cad)
    if (params.hint) formData.append('hint', params.hint)
    formData.append('projectId', params.floorId)
    if (params.sourceName) formData.append('sourceName', params.sourceName)
    if (params.pageNumber !== undefined) formData.append('pageNumber', String(params.pageNumber))
    if (params.image) formData.append('background', 'true')

    return requestOfficeApi<FloorPlanAnalyzeResponse>('POST', '/api/v1/floor-plan/analyze', { body: formData })
  }

  async function getFloorPlan(analysisId: string, analysisRevision?: number, signal?: AbortSignal): Promise<FloorPlanAnalysisResponse> {
    const query = analysisRevision !== undefined ? `?analysisRevision=${analysisRevision}` : ''
    return requestOfficeApi<FloorPlanAnalysisResponse>('GET', `/api/v1/floor-plan/${analysisId}${query}`, { signal })
  }

  async function confirmFloorPlanRooms(
    analysisId: string,
    request: FloorPlanConfirmRequest,
  ): Promise<FloorPlanAnalysisResponse> {
    return requestOfficeApi<FloorPlanAnalysisResponse>('PUT', `/api/v1/floor-plan/${analysisId}/rooms`, { body: request })
  }

  return {
    analyzeFloorPlan,
    getFloorPlan,
    confirmFloorPlanRooms,
  }
}
