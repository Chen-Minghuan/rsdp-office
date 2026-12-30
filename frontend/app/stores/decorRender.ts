import { defineStore } from 'pinia'
import type { FurnitureObject } from '~/types/office'
import type { RenderPreview, RenderPreviewRequest } from '~/types/renderPreview'
import type { CameraViewSnapshot } from '~/utils/furniture3d/cameraView'

type Canvas = Parameters<ReturnType<typeof useOfficeApi>['saveCanvas']>[0]
interface Submission {
  key: string
  floorId: string
  canvas: Canvas
  request: RenderPreviewRequest
  camera: CameraViewSnapshot | null
  orientationPlan: boolean
}
interface Receipt {
  waiting: boolean
  fallback: boolean
  job?: RenderPreview
  error?: string
  uncertain?: RenderPreviewRequest
}

async function exportGuide({ canvas, request, camera, orientationPlan }: Submission) {
  if (request.sceneReference) return
  const room = canvas.objects.find(item => item.kind === 'zone' && item.id === request.zoneId)
  if (room?.kind !== 'zone' || !request.decoration) throw new Error('当前空间不可用，请重新打开预览。')
  const items = canvas.objects.filter((item): item is FurnitureObject => item.kind === 'furniture' && item.zoneId === room.id)
  const { captureRenderScene, captureRenderSceneFromCamera } = await import('~/utils/furniture3d/captureRenderScene')
  const guide = request.referenceMode === 'GUIDE_PRODUCT'
    ? captureRenderSceneFromCamera(room, items, request.decoration, camera, orientationPlan)
    : captureRenderScene(room, items, request.decoration)
  if (!guide) throw new Error('装修底图导出失败。可以重试，或切换为标准多图生成。')
  request.sceneReference = guide
}

async function afterPaint() {
  await nextTick()
  await new Promise<void>(resolve => {
    const timeout = setTimeout(resolve, 120)
    requestAnimationFrame(() => setTimeout(() => { clearTimeout(timeout); resolve() }, 0))
  })
}

export const useDecorRenderStore = defineStore('decor-render', () => {
  const auth = useAuth()
  const office = useOfficeApi()
  const receipts = shallowReactive<Record<string, Receipt>>({})
  watch(auth.sessionGeneration, () => {
    for (const key of Object.keys(receipts)) delete receipts[key]
  }, { flush: 'sync' })

  async function submit(input: Submission) {
    const { key, floorId, request } = input
    if (receipts[key]?.waiting) return
    const generation = auth.sessionGeneration.value
    const current = () => generation === auth.sessionGeneration.value && !auth.sessionChangePending.value
    const api = useRenderPreviewApi(floorId, auth.user.value?.userId)
    const fallback = request.referenceMode === 'GUIDE_PRODUCT' && !request.sceneReference && !input.camera
    receipts[key] = { waiting: true, fallback }
    let uncertain: RenderPreviewRequest | undefined
    try {
      await afterPaint()
      if (!current()) throw new Error('登录会话已变更，请重试。')
      const results = await Promise.allSettled([office.saveCanvas(input.canvas, floorId), exportGuide(input)])
      for (const result of results) if (result.status === 'rejected') throw result.reason
      if (!current()) throw new Error('登录会话已变更，请重试。')
      uncertain = request
      try { sessionStorage.setItem(key, JSON.stringify(request)) } catch {}
      const job = await api.create(request)
      if (!job?.previewId || !job.snapshot || !['CONCEPT_PREVIEW', 'CONFIRMED_SCHEME'].includes(job.purpose)) {
        throw new Error('效果预览接口返回无效，请刷新生成记录。')
      }
      if (generation !== auth.sessionGeneration.value) return
      try { sessionStorage.removeItem(key) } catch {}
      receipts[key] = { waiting: false, job, fallback }
    } catch (failure: any) {
      if (generation !== auth.sessionGeneration.value) return
      receipts[key] = { waiting: false, fallback, uncertain, error: failure?.data?.message || failure?.message || '软装提交失败，请重试。' }
    }
  }

  return { receipts, submit }
})
