import { authEnabled } from '~/composables/useAuth'
import { withApiBase } from '~/utils/apiBase'
import { projectPermissionsFor } from '~/utils/projectPermissions'

/** 只为已打开的全案清单保持一条连接，不订阅演示、工厂账号或外部业务员。 */
export function useProjectPriceStream(preview: Readonly<Ref<boolean>>) {
  if (!import.meta.client || !authEnabled || typeof EventSource === 'undefined') return
  const workspace = useWorkspaceStore()
  const { user, storageScope, sessionGeneration, sessionChangePending } = useAuth()
  const projectId = computed(() => {
    const actor = user.value
    const project = workspace.currentProject
    if (preview.value || sessionChangePending.value || workspace.switching || !project || actor?.workspaceType !== 'DEALER' || actor.factorySales) return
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
    // 连接建立前或断线期间可能已经变价。由浏览器自动重连，重连后重新核价。
    stream.addEventListener('open', refresh)
    stream.addEventListener('price-changed', refresh)
    onCleanup(() => {
      stream.removeEventListener('open', refresh)
      stream.removeEventListener('price-changed', refresh)
      stream.close()
    })
  }, { immediate: true, flush: 'sync' })
}
