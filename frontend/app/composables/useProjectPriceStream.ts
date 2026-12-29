import { authEnabled } from '~/composables/useAuth'
import { withApiBase } from '~/utils/apiBase'
import { projectPermissionsFor } from '~/utils/projectPermissions'

export function useProjectPriceStream(disabled: Readonly<Ref<boolean>>, refreshOnFirstOpen = true) {
  if (!import.meta.client || !authEnabled || typeof EventSource === 'undefined') return
  const workspace = useWorkspaceStore()
  const { user, storageScope, sessionGeneration, sessionChangePending } = useAuth()
  const projectId = computed(() => {
    const actor = user.value
    const project = workspace.currentProject
    if (disabled.value || sessionChangePending.value || workspace.switching || !project || actor?.workspaceType !== 'DEALER' || actor.factorySales) return
    if (actor.role === 'DEALER' || (actor.role === 'USER' && projectPermissionsFor(project, actor.userId).includes('READ'))) {
      return project.projectId
    }
  })

  watch([projectId, storageScope, sessionGeneration], ([id, scope, generation], _, onCleanup) => {
    if (!id) return
    const url = withApiBase('/api/v1/office/projects/' + encodeURIComponent(id) + '/price-events')
    const stream = new EventSource(url, { withCredentials: true })
    function refresh() {
      if (projectId.value === id && storageScope.value === scope && sessionGeneration.value === generation) {
        window.dispatchEvent(new Event('office:pricing-changed'))
      }
    }
    let opened = false
    function onOpen() {
      if (opened || refreshOnFirstOpen) refresh()
      opened = true
    }
    stream.addEventListener('open', onOpen)
    stream.addEventListener('price-changed', refresh)
    onCleanup(() => {
      stream.removeEventListener('open', onOpen)
      stream.removeEventListener('price-changed', refresh)
      stream.close()
    })
  }, { immediate: true, flush: 'sync' })
}
