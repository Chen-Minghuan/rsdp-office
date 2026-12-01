import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import type { ProductBundle } from '~/types/productScheme'
import { productBundleError } from '~/utils/productBundleError'

export function copyProductBundle(bundle: ProductBundle): ProductBundle {
  return { ...bundle, items: bundle.items.map(item => ({ ...item })) }
}

/** 组合是个人资产，草稿及写队列不随来源面板卸载；每次会话变化清理并拒绝旧响应。 */
export const useProductBundlesStore = defineStore('product-bundles', () => {
  const api = useOfficeApi()
  const { storageScope } = useAuth()
  const bundles = ref<ProductBundle[]>([])
  const drafts = ref<Record<string, ProductBundle>>({})
  const available = ref(false)
  const loading = ref(false)
  const error = ref('')
  const notice = ref('')
  const edits = ref<Record<string, number>>({})
  const savedEdits = ref<Record<string, number>>({})
  const writing = ref<string[]>([])
  const deleting = ref<string[]>([])
  const jobs = new Map<string, Promise<ProductBundle | null>>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  let loadJob: Promise<void> | null = null
  let epoch = 0
  let listRead = 0

  const hasUnsaved = (id: string) => (edits.value[id] || 0) !== (savedEdits.value[id] || 0)
  const pendingIds = computed(() => [...new Set([
    ...writing.value, ...deleting.value, ...Object.keys(edits.value).filter(hasUnsaved),
  ])])
  const saving = computed(() => writing.value.length > 0 || deleting.value.length > 0)

  function cancelTimer(id: string) {
    clearTimeout(timers.get(id))
    timers.delete(id)
  }

  function $reset() {
    epoch++
    listRead++
    for (const id of timers.keys()) cancelTimer(id)
    jobs.clear()
    loadJob = null
    bundles.value = []
    drafts.value = {}
    edits.value = {}
    savedEdits.value = {}
    writing.value = []
    deleting.value = []
    available.value = false
    loading.value = false
    error.value = ''
    notice.value = ''
  }
  watch(storageScope, $reset, { flush: 'sync' })

  async function load() {
    if (loadJob) return loadJob
    const session = epoch, read = ++listRead
    loading.value = true
    error.value = ''
    const run = (async () => {
      try {
        const rows = await api.loadProductBundles()
        if (session !== epoch || read !== listRead) return
        if (!Array.isArray(rows)) throw new Error('商品组合服务暂不可用')
        bundles.value = rows
        for (const row of rows) {
          if (drafts.value[row.bundleId] && !pendingIds.value.includes(row.bundleId)) {
            drafts.value[row.bundleId] = copyProductBundle(row)
          }
        }
        available.value = true
      } catch (failure) {
        if (session !== epoch || read !== listRead) return
        available.value = false
        error.value = productBundleError(failure, '暂时无法读取商品组合，请重试。', '当前服务暂未提供商品组合，更新服务后可重试。')
      } finally {
        if (session === epoch) {
          loading.value = false
          loadJob = null
        }
      }
    })()
    loadJob = run
    return run
  }

  function edit(bundle: ProductBundle) {
    // 收起/展开始终取同一草稿，不把已编辑内容替换成列表里的旧快照。
    if (!drafts.value[bundle.bundleId]) drafts.value[bundle.bundleId] = copyProductBundle(bundle)
    return drafts.value[bundle.bundleId]!
  }

  function changed(id: string, debounce = false) {
    edits.value[id] = (edits.value[id] || 0) + 1
    cancelTimer(id)
    if (debounce) timers.set(id, setTimeout(() => { void save(id) }, 600))
    else void save(id)
  }

  function save(id: string): Promise<ProductBundle | null> {
    cancelTimer(id)
    const existing = jobs.get(id)
    if (existing) return existing
    const draft = drafts.value[id]
    if (!available.value || !draft?.name.trim() || deleting.value.includes(id)) return Promise.resolve(null)
    if (!hasUnsaved(id) && draft.revision > 0) return Promise.resolve(draft)
    const session = epoch
    writing.value = [...writing.value, id]
    error.value = ''
    notice.value = ''
    const run = (async () => {
      // 先注册任务，再开始请求，保证所有同组合修改进入同一个写循环。
      await Promise.resolve()
      let result: ProductBundle | null = null
      try {
        while (session === epoch && !deleting.value.includes(id)) {
          const current = drafts.value[id]
          if (!current?.name.trim() || (!hasUnsaved(id) && current.revision > 0)) break
          const version = edits.value[id] || 0
          const payload = {
            name: current.name, revision: current.revision,
            items: current.items.map(({ rspuId, variantId, quantity }) => ({ rspuId, variantId, quantity })),
          }
          result = await api.saveProductBundle(id, payload)
          if (session !== epoch) return null
          listRead++
          bundles.value = [result, ...bundles.value.filter(row => row.bundleId !== id)]
          savedEdits.value[id] = version
          if ((edits.value[id] || 0) === version) drafts.value[id] = copyProductBundle(result)
          else drafts.value[id]!.revision = result.revision
          notice.value = '组合已保存'
          // 请求期间的新编辑仍在 drafts 中，下一轮使用最新 revision 写入。
        }
        return result
      } catch (failure) {
        if (session === epoch) error.value = productBundleError(failure, '暂时无法保存商品组合，请重试。')
        return null
      } finally {
        if (session === epoch) {
          jobs.delete(id)
          writing.value = writing.value.filter(key => key !== id)
        }
      }
    })()
    jobs.set(id, run)
    return run
  }

  async function remove(id: string) {
    if (deleting.value.includes(id)) return false
    const session = epoch
    cancelTimer(id)
    deleting.value = [...deleting.value, id]
    error.value = ''
    notice.value = ''
    try {
      // 在途保存先完成并更新草稿 revision；尚未发送的修改无需在删除前落库。
      await jobs.get(id)
      if (session !== epoch) return false
      const current = drafts.value[id] || bundles.value.find(row => row.bundleId === id)
      if (!current?.revision) return false
      await api.deleteProductBundle(id, current.revision)
      if (session !== epoch) return false
      listRead++
      bundles.value = bundles.value.filter(row => row.bundleId !== id)
      delete drafts.value[id]
      delete edits.value[id]
      delete savedEdits.value[id]
      notice.value = '组合已删除'
      return true
    } catch (failure) {
      if (session === epoch) {
        deleting.value = deleting.value.filter(key => key !== id)
        if (hasUnsaved(id)) await save(id)
        if (session === epoch) error.value = productBundleError(failure, '暂时无法删除商品组合，请重试。')
      }
      return false
    } finally {
      if (session === epoch) deleting.value = deleting.value.filter(key => key !== id)
    }
  }

  return { bundles, drafts, available, loading, error, notice, pendingIds, saving, edit, changed, save, remove, load, hasUnsaved, $reset }
})
