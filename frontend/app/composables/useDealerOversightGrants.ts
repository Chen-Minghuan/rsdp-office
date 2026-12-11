import { apiBase } from '~/utils/apiBase'

export interface DealerOversightGrants {
  workspaceId: string
  businessEnabled: boolean
  financeEnabled: boolean
  version: number
}

const path = `${apiBase}/api/v1/office/workspace/oversight-grants`

export function useDealerOversightGrants(workspaceId: string) {
  async function request(method: 'GET' | 'PUT', body?: DealerOversightGrants) {
    const result = await $fetch<{ code: number; message: string; data: DealerOversightGrants }>(path, {
      method, body, credentials: 'include', cache: 'no-store', retry: 0, ignoreResponseError: true,
    })
    if (result.code !== 200) throw new Error(result.message || '监管授权请求失败')
    const value = result.data
    if (value?.workspaceId !== workspaceId || typeof value.businessEnabled !== 'boolean'
      || typeof value.financeEnabled !== 'boolean' || !Number.isInteger(value.version) || value.version < 0) {
      throw new Error('无法核对本区监管授权，请刷新页面后重试')
    }
    return value
  }

  return {
    loadGrants: () => request('GET'),
    saveGrants: (input: DealerOversightGrants) => request('PUT', input),
  }
}
