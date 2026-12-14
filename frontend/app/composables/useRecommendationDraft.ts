import { createRecommendationDraftSaver } from '~/utils/recommendationDraft'

/** Scoped to the panel, account, floor and complete draft, including the scheme token. */
export function useRecommendationDraft({ reuseSaved = false } = {}) {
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
    const scope = auth.storageScope.value
    const requireCurrent = () => {
      if (store.workspaceId !== floorId || auth.storageScope.value !== scope
        || store.canvasRevision !== snapshot.revision || store.schemeToken !== snapshot.schemeToken) {
        throw new Error('楼层或排版已变化，请从产品选型重新进入')
      }
    }
    if (reuseSaved) {
      const saved = await api.loadCanvas(floorId)
      requireCurrent()
      if (saved && (saved.schemeToken !== snapshot.schemeToken || saved.revision > snapshot.revision)) {
        throw new Error('已保存的排版版本已变化，请重新加载后选品')
      }
      if (saved?.revision === snapshot.revision) return saved.revision
    }
    const key = JSON.stringify([scope, floorId, snapshot])
    await saveOnce(key, async () => {
      if (!(await api.saveCanvas(snapshot, floorId))) throw new Error('未能确认画布草稿已保存，请重试')
    })
    if (reuseSaved) requireCurrent()
    return snapshot.revision
  }
}
