import { apiBase } from '~/utils/apiBase'

interface WorkspacePricing {
  workspaceId: string
  coefficient: number
  version: number
}

interface ProjectPricing {
  projectId: string
  workspaceCoefficient: number
  projectCoefficient: number | null
  effectiveCoefficient: number
  version: number
  workspaceVersion: number
}

type Pricing = WorkspacePricing | ProjectPricing
type Update = WorkspacePricing | Omit<ProjectPricing, 'workspaceCoefficient' | 'effectiveCoefficient'>

export function validCoefficient(value: number) {
  return Number.isFinite(value) && value > 0 && value <= 100 && Math.round(value * 10000) / 10000 === value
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
    if (data && Number.isInteger(data.version) && data.version >= 0) {
      if (scope === 'workspace' && 'workspaceId' in data && data.workspaceId === id && validCoefficient(data.coefficient)) return data
      if (scope === 'project' && 'projectId' in data && data.projectId === id
        && Number.isInteger(data.workspaceVersion) && data.workspaceVersion >= 0
        && validCoefficient(data.workspaceCoefficient) && validCoefficient(data.effectiveCoefficient)
        && (data.projectCoefficient == null || validCoefficient(data.projectCoefficient))
        && data.effectiveCoefficient >= data.workspaceCoefficient) return data
    }
    throw new Error('无法核对当前系数，请重新加载')
  }
  function update(current: Pricing, coefficient: number | null) {
    if ('projectId' in current) {
      return request({
        projectId: current.projectId, projectCoefficient: coefficient,
        version: current.version, workspaceVersion: current.workspaceVersion,
      })
    }
    if (coefficient == null) throw new Error('请输入经销区系数')
    return request({ workspaceId: current.workspaceId, coefficient, version: current.version })
  }
  return { load: () => request(), update }
}
