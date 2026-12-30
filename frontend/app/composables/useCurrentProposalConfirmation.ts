export function useCurrentProposalConfirmation(active: Ref<boolean>) {
  const store = useOfficeStore()
  const api = useOfficeApi()
  const currentConfirmation = ref<string>()

  watch([active, () => store.apiReady, () => store.workspaceId, () => store.designZoneId, () => store.canvasRevision, () => store.schemeToken],
    async ([open, ready, floorId, zoneId, revision], _, onCleanup) => {
      currentConfirmation.value = undefined
      if (!open || !ready || !floorId || !zoneId) return
      let current = true
      onCleanup(() => { current = false })
      const confirmation = await api.loadProposalConfirmation(floorId).catch(() => null)
      if (current && confirmation?.current && confirmation.canvasRevision === revision) {
        currentConfirmation.value = confirmation.confirmationId
      }
    }, { immediate: true })

  return currentConfirmation
}
