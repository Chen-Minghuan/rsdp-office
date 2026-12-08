<script setup lang="ts">
import type { BundleDisplayItem, ProductBundle } from '~/types/productScheme'
import { catalogProductPath } from '~/utils/catalogProductReference'
import { storeToRefs } from 'pinia'

const props = withDefaults(defineProps<{
  canApplySingle?: boolean
  canBatchApply?: boolean
  applying?: boolean
}>(), { canApplySingle: false, canBatchApply: false, applying: false })
const available = defineModel<boolean>('available', { default: false })
const emit = defineEmits<{
  selected: [bundle: ProductBundle | null]
  apply: [bundle: ProductBundle]
  applyItem: [item: BundleDisplayItem]
}>()
const model = useProductBundlesStore()
const { bundles, loading, saving, error, notice } = storeToRefs(model)
watch(() => model.available, value => { available.value = value }, { immediate: true })
const activeId = ref<string | null>(null)
const active = computed(() => activeId.value ? model.drafts[activeId.value] || null : null)
const showItems = ref(true)
const displayBundles = computed(() => active.value && !bundles.value.some(bundle => bundle.bundleId === active.value?.bundleId)
  ? [active.value, ...bundles.value]
  : bundles.value)
function flushActive() {
  if (activeId.value && model.hasUnsaved(activeId.value)) void model.save(activeId.value)
}

function load() { return model.load() }

function select(bundle: ProductBundle | null) {
  flushActive()
  if (bundle) model.edit(bundle)
  activeId.value = bundle?.bundleId || null
  emit('selected', active.value)
  showItems.value = true
  error.value = ''
  notice.value = ''
}

function toggleBundle(bundle: ProductBundle) {
  if (active.value?.bundleId === bundle.bundleId) select(null)
  else select(bundle)
}

onMounted(load)
onBeforeUnmount(flushActive)
</script>

<template>
  <section class="bundle-panel" aria-label="自选商品组合">
    <header class="bundle-heading">
      <h2>自选组合</h2>
    </header>
    <p v-if="loading" role="status">正在读取组合…</p>
    <div v-else-if="displayBundles.length" class="bundle-list">
      <article v-for="bundle in displayBundles" :key="bundle.bundleId" class="bundle-card" :class="{ 'is-active': active?.bundleId === bundle.bundleId }" data-testid="bundle-card">
        <div class="bundle-card-heading">
          <button type="button" class="bundle-select" :aria-pressed="active?.bundleId === bundle.bundleId" :disabled="saving" @click="toggleBundle(bundle)">
            <strong>{{ bundle.name || '未命名组合' }}</strong>
            <small>{{ bundle.items.reduce((sum, item) => sum + item.quantity, 0) }} 件</small>
          </button>
          <button type="button" class="bundle-toggle" :aria-label="active?.bundleId === bundle.bundleId ? '收起组合' : '展开组合'" :aria-expanded="active?.bundleId === bundle.bundleId" @click="toggleBundle(bundle)">
            <span :class="{ 'is-expanded': active?.bundleId === bundle.bundleId }">›</span>
          </button>
        </div>
        <form v-if="active?.bundleId === bundle.bundleId" class="bundle-editor" @submit.prevent>
          <fieldset :disabled="saving">
            <div class="bundle-visuals">
              <div v-for="item in active.items" :key="`visual-${JSON.stringify([item.rspuId, item.variantId])}`" class="bundle-thumb bundle-item-image">
                <ProductImagePreview :src="item.imageUrl" :alt="item.name || '商品图片'" size="small" />
              </div>
            </div>
            <button v-if="active.items.length" type="button" class="bundle-collapse" @click="showItems = !showItems">{{ showItems ? '收起商品' : '展开商品' }}</button>
            <ul v-if="active.items.length && showItems" class="bundle-items">
              <li v-for="item in active.items" :key="JSON.stringify([item.rspuId, item.variantId])">
                <ProductImagePreview :src="item.imageUrl" :alt="item.name || '商品图片'" size="small" class="bundle-row-image" />
                <div>
                  <NuxtLink v-if="item.available !== false && item.name" :to="catalogProductPath(item.rspuId)">{{ item.name }}</NuxtLink>
                  <strong v-else>{{ item.name || '商品' }}（已失效 / 不可用）</strong>
                  <small>{{ item.variant || '规格待补充' }} · 数量 {{ item.quantity }}</small>
                  <ProductBundleItemPrice :item="item" />
                  <button type="button" class="bundle-apply-item" :disabled="saving || props.applying || !props.canApplySingle || item.available === false"
                    :title="!props.canApplySingle ? '请先在画布或下方选择家具' : item.available === false ? '商品已失效，不能应用' : undefined"
                    @click="emit('applyItem', item)">应用到当前家具</button>
                </div>
              </li>
            </ul>
            <p v-else-if="!active.items.length">该组合暂无商品，请到商品库添加。</p>
            <button type="button" class="bundle-apply" data-testid="apply-bundle"
              :disabled="saving || props.applying || !props.canBatchApply || model.pendingIds.includes(bundle.bundleId)"
              :title="model.pendingIds.includes(bundle.bundleId) ? '组合保存中，保存成功后可应用' : !props.canBatchApply ? '当前空间没有待选家具' : undefined"
              @click="emit('apply', bundle)">{{ props.applying ? '处理中…' : '应用当前组合' }}</button>
          </fieldset>
        </form>
      </article>
    </div>
    <p v-else-if="available && !active">将常用商品保存为组合，可在房间方案中使用。</p>

    <p v-if="error" role="alert" class="bundle-error">{{ error }} <button v-if="!active" type="button" @click="load">重试</button></p>
    <p v-if="notice" role="status">{{ notice }}</p>
      </section>
</template>

<style scoped>
.bundle-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: .65rem;
  padding: .75rem;
  background: white;
  border: 1px solid var(--color-line);
  color: var(--color-accent-ink);
  font-size: .75rem;
  overflow-wrap: anywhere;
}
.bundle-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: .55rem;
}
.bundle-heading h2 {
  font-size: 1rem;
  font-weight: 700;
}
.bundle-heading p {
  margin-top: .3rem;
  font-size: .68rem;
  line-height: 1.5;
}
.bundle-panel button,
.bundle-panel input,
.bundle-panel select {
  min-width: 0;
  max-width: 100%;
  border: 1px solid var(--color-accent-line);
  border-radius: 7px !important;
  background: white;
  color: inherit;
  padding: .36rem .5rem;
}
.bundle-panel button:disabled,
.bundle-panel fieldset:disabled {
  opacity: .5;
}
      .bundle-list,
.bundle-editor fieldset,
.bundle-items {
  display: grid;
  min-width: 0;
  gap: .45rem;
}
.bundle-card {
  min-width: 0;
  border: 1px solid var(--color-accent-line);
  border-radius: 14px !important;
  background: white;
  padding: .55rem;
}
.bundle-card.is-active {
  border-color: var(--color-accent);
  box-shadow: 0 0 0 1px var(--color-accent);
}
.bundle-card-heading {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: .3rem;
}
.bundle-select {
  display: flex;
  min-width: 0;
  flex: 1 1 0;
  align-items: center;
  justify-content: space-between;
  gap: .4rem;
  border: 0 !important;
  text-align: left;
}
.bundle-select strong {
  min-width: 0;
  overflow: hidden;
  font-size: .85rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bundle-select small {
  flex: none;
  color: var(--color-accent-ink);
  font-size: .68rem;
}
.bundle-toggle {
  display: grid;
  width: 28px;
  height: 28px;
  flex: none;
  place-items: center;
  border: 0 !important;
  color: var(--color-accent);
  font-size: 1.25rem;
  line-height: 1;
}
.bundle-toggle span {
  display: block;
  transition: transform .16s ease;
}
.bundle-toggle span.is-expanded {
  transform: rotate(90deg);
}
.bundle-editor {
  margin-top: .55rem;
  border-top: 1px solid var(--color-accent-line);
  padding-top: .55rem;
}
.bundle-visuals {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .45rem;
}
.bundle-thumb {
  display: grid;
  min-width: 0;
  min-height: 96px;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--color-line);
  border-radius: 9px !important;
  background: #faf8fc;
}
.bundle-item-image {
  width: 100%;
  height: 100%;
}
.bundle-collapse {
  width: 100%;
}
.bundle-items li {
  display: grid;
  min-width: 0;
  grid-template-columns: 42px minmax(0, 1fr);
  align-items: center;
  gap: .4rem;
  border: 1px solid var(--color-line);
  border-radius: 8px !important;
  padding: .45rem;
}
.bundle-row-image {
  width: 42px;
  height: 42px;
  overflow: hidden;
  border-radius: 5px !important;
  background: #faf8fc;
}
.bundle-items li > div {
  min-width: 0;
}
.bundle-items strong,
.bundle-items a,
.bundle-items small {
  display: block;
  overflow-wrap: anywhere;
}
.bundle-items a {
  color: var(--color-accent-ink);
  font-weight: 600;
}
.bundle-items small {
  overflow: hidden;
  color: var(--color-muted);
  font-size: .65rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bundle-panel .bundle-apply {
  width: 100%;
  margin-top: .55rem;
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: white;
  font-weight: 700;
}
.bundle-panel .bundle-apply-item {
  margin-top: .35rem;
  padding: .3rem .45rem;
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: white;
  font-size: .62rem;
}
.bundle-panel p {
  color: var(--color-muted);
}
.bundle-panel .bundle-error {
  color: #9b2c39;
}
</style>
