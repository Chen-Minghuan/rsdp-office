import { createRecommendationDraftSaver } from '~/utils/recommendationDraft'

/** Scoped to the panel, account, floor and complete draft, including the scheme token. */
export function useRecommendationDraft() {
  const store = useOfficeStore()
  const api = useOfficeApi()
  const auth = useAuth()
  const saveOnce = createRecommendationDraftSaver()

  return async (floorId = store.workspaceId) => {
    // 楼层切换后不能再把当前 store 当作原楼层草稿保存。
    if (store.workspaceId !== floorId) throw new Error('楼层已切换，无法保存原楼层选品草稿')
    const snapshot = JSON.parse(JSON.stringify({
      objects: store.objects, files: store.files, mode: store.canvasMode,
      designZoneId: store.designZoneId, revision: store.canvasRevision,
      schemeToken: store.schemeToken, blank: store.blank,
    }))
    const key = JSON.stringify([auth.storageScope.value, floorId, snapshot])
    await saveOnce(key, () => api.saveCanvas(snapshot, floorId))
  }
}
