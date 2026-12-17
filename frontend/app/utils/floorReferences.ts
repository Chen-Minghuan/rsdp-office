import type { ProjectReferenceImage } from '~/types/workspace'
import { toRelativeUploadPath } from '~/composables/useWorkspaceApi'

export const FLOOR_REFERENCE_MAX = 10
export const FLOOR_REFERENCE_ACCEPT = 'image/jpeg,image/png,image/webp'

export function floorReferenceFromUpload(url: string, file?: File): ProjectReferenceImage {
  return {
    url: toRelativeUploadPath(url),
    name: file?.name?.replace(/\.[^.]+$/, '') || '',
  }
}
