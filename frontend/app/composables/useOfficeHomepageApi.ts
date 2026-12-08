import type { HomepageCase, HomepageCaseId, HomepageCaseUpdate, HomepageCopy, HomepageEntry, HomepageImageId, HomepageSnapshot } from '~/utils/officeHomepage'
import { isDefaultHomepageCase } from '~/utils/officeHomepage'
import { withApiBase } from '~/utils/apiBase'

interface Response<T> {
  code: number
  message: string
  data: T
}

interface ImageEdit<T> {
  revision: string | null
  imageRevision: string | null
  restoreDefaultImage: boolean
  value: T
}

async function request<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: FormData | object): Promise<T> {
  const response = await $fetch<Response<T>>(withApiBase('/api/v1/office' + path), {
    method, body, credentials: 'include',
  })
  if (response.code !== 200) throw new Error(response.message || '首页内容请求失败')
  return response.data
}

export function useOfficeHomepageApi() {
  const baseUrl = useRuntimeConfig().app.baseURL.replace(/\/$/, '')
  const imagePath = (id: HomepageImageId) => '/homepage/images/' + id
  const casesPath = '/admin/homepage/cases'
  function imageForm(part: 'value' | 'edit', value: object, file?: File) {
    const form = new FormData()
    form.set(part, new Blob([JSON.stringify(value)], { type: 'application/json' }))
    if (file) form.set('file', file)
    return form
  }
  return {
    load: () => request<HomepageSnapshot>('/homepage', 'GET'),
    defaultImage: (id: HomepageImageId) => id === 'hero' || isDefaultHomepageCase(id) ? baseUrl + '/homepage/' + id + '.webp' : undefined,
    image: (id: HomepageImageId, revision: string) => withApiBase('/api/v1/office' + imagePath(id) + '/' + encodeURIComponent(revision)),
    saveCopy: (edit: ImageEdit<HomepageCopy>, file?: File) =>
      request<{ copy: HomepageEntry<HomepageCopy>; imageRevision: string | null }>('/admin/homepage/copy', 'PUT', imageForm('edit', edit, file)),
    createCase: (value: HomepageCase, file: File) => request<HomepageCaseUpdate>(casesPath, 'POST', imageForm('value', value, file)),
    saveCase: (id: HomepageCaseId, edit: ImageEdit<HomepageCase>, file?: File) =>
      request<HomepageCaseUpdate>(casesPath + '/' + id, 'PUT', imageForm('edit', edit, file)),
    removeCase(id: HomepageCaseId, revision: string | null, imageRevision: string | null) {
      const query = new URLSearchParams()
      if (revision) query.set('revision', revision)
      if (imageRevision) query.set('imageRevision', imageRevision)
      return request<void>(casesPath + '/' + id + (query.size ? '?' + query : ''), 'DELETE')
    },
  }
}
