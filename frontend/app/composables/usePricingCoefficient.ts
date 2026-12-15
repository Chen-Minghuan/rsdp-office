import { apiBase } from '~/utils/apiBase'
import type { QuotationPricingMode } from '~/types/office'

interface WorkspacePricing {
  workspaceId: string
  pricingMode: QuotationPricingMode | null
  coefficient: number
  version: number
}

interface ProjectPricing {
  projectId: string
  pricingMode: QuotationPricingMode | null
  workspaceCoefficient: number
  projectCoefficient: number | null
  effectiveCoefficient: number
  version: number
  workspaceVersion: number
}

type Pricing = WorkspacePricing | ProjectPricing
type Update = WorkspacePricing | Omit<ProjectPricing, 'workspaceCoefficient' | 'effectiveCoefficient'>

export function validCoefficient(value: number, mode: QuotationPricingMode) {
  if (!Number.isFinite(value) || value <= 0 || Math.round(value * 10000) / 10000 !== value) return false
  return mode === 'MARGIN' ? value < 1 : mode === 'COEFFICIENT' && value <= 100
}

export function pricingInput(value: number, mode: QuotationPricingMode) {
  return String(mode === 'MARGIN' ? Math.round(value * 10000) / 100 : value)
}

export function pricingLabel(value: number, mode: QuotationPricingMode) {
  return mode === 'MARGIN' ? pricingInput(value, mode) + '%' : '× ' + value
}

export function usePricingCoefficient(scope: 'workspace' | 'project', id: string) {
  const endpoint = scope === 'workspace' ? 'workspace' : `projects/${encodeURIComponent(id)}`
  async function request(body?: Update): Promise<Pricing> {
    const result = await $fetch<{ code: number; message: string; data: Pricing }>(
      `${apiBase}/api/v1/office/${endpoint}/pricing`, {
        method: body ? 'PUT' : 'GET', body, credentials: 'include', cache: 'no-store', retry: 0, ignoreResponseError: true,
      },
    )
    if (result.code !== 200) throw new Error(result.message || '系数请求失败，请重新加载')
    const data = result.data
    if (data && Number.isInteger(data.version) && data.version >= 0 && data.pricingMode !== undefined) {
      const mode = data.pricingMode ?? 'COEFFICIENT'
      if (scope === 'workspace' && 'workspaceId' in data && data.workspaceId === id && validCoefficient(data.coefficient, mode)) return data
      if (scope === 'project' && 'projectId' in data && data.projectId === id
        && Number.isInteger(data.workspaceVersion) && data.workspaceVersion >= 0
        && validCoefficient(data.workspaceCoefficient, mode) && validCoefficient(data.effectiveCoefficient, mode)
        && (data.projectCoefficient == null || validCoefficient(data.projectCoefficient, mode))
        && data.effectiveCoefficient === Math.max(data.workspaceCoefficient, data.projectCoefficient ?? 0)) return data
    }
    throw new Error('无法核对当前系数，请重新加载')
  }
  function update(current: Pricing, coefficient: number | null, pricingMode: QuotationPricingMode) {
    if ('projectId' in current) {
      if (!current.pricingMode || current.pricingMode !== pricingMode) throw new Error('项目须沿用经销区计价方式')
      return request({
        projectId: current.projectId, projectCoefficient: coefficient, pricingMode: current.pricingMode,
        version: current.version, workspaceVersion: current.workspaceVersion,
      })
    }
    if (coefficient == null) throw new Error('请输入经销区系数')
    return request({ workspaceId: current.workspaceId, coefficient, pricingMode, version: current.version })
  }
  return { load: () => request(), update }
}
