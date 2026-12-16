<script setup lang="ts">
import type { QuotationPricingMode } from '~/types/office'
import { pricingInput, pricingLabel, usePricingCoefficient, validCoefficient } from '~/composables/usePricingCoefficient'

const props = defineProps<{ scope: 'workspace' | 'project'; targetId: string; embedded?: boolean }>()
const { storageScope } = useAuth()
// 父组件按登录身份和目标 ID 设置 key。切换时销毁旧表单，迟到的结果不会替换新项目的数据。
const api = usePricingCoefficient(props.scope, props.targetId)
const saved = shallowRef<Awaited<ReturnType<typeof api.load>>>()
const project = computed(() => saved.value && 'projectId' in saved.value ? saved.value : null)
const label = computed(() => props.scope === 'project' ? '项目系数' : '经销区系数')
const original = computed(() => saved.value && 'workspaceId' in saved.value
  ? saved.value.coefficient : project.value?.projectCoefficient ?? null)
const mode = ref<QuotationPricingMode>('COEFFICIENT')
const margin = computed(() => mode.value === 'MARGIN')
const valueLabel = computed(() => margin.value ? (project.value ? '项目毛利率' : '经销区毛利率') : label.value)
const waitingForDealer = computed(() => !!project.value && project.value.pricingMode == null)
const draft = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const inputValue = computed(() => {
  const text = draft.value.trim()
  if (!text) return null
  const pattern = margin.value ? /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/ : /^(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/
  if (!pattern.test(text)) return NaN
  // 百分数精确到 0.01%，接口统一使用四位小数。
  return margin.value ? Math.round(Number(text) * 100) / 10000 : Number(text)
})
const validation = computed(() => {
  if (!saved.value || waitingForDealer.value) return ''
  const value = inputValue.value
  if (value == null) return project.value ? '' : '请输入' + valueLabel.value
  if (!validCoefficient(value, mode.value)) {
    return margin.value ? '毛利率须大于 0% 且小于 100%，最多保留 2 位小数' : '系数须大于 0 且不超过 100，最多保留 4 位小数'
  }
  // 调高下限前保存的原值仍有效。仅在提交新值时限制下限。
  if (project.value && value !== original.value && value < project.value.workspaceCoefficient) {
    return margin.value
      ? `项目毛利率不能低于经销区毛利率 ${pricingLabel(project.value.workspaceCoefficient, mode.value)}`
      : `项目系数不能低于经销区系数 ${project.value.workspaceCoefficient}`
  }
  return ''
})
const switching = computed(() => !!saved.value?.pricingMode && mode.value !== saved.value.pricingMode)
const dirty = computed(() => mode.value !== saved.value?.pricingMode || inputValue.value !== original.value)
const canSave = computed(() => saved.value && !waitingForDealer.value && !busy.value && !validation.value && !error.value && dirty.value)
let active = true
onBeforeUnmount(() => { active = false })
onMounted(() => sync())

function selectMode(next: QuotationPricingMode) {
  if (busy.value || project.value || next === mode.value) return
  mode.value = next
  // 切换时不把原来的倍数误当成百分数，切回时恢复已保存值。
  draft.value = next === (saved.value?.pricingMode ?? 'COEFFICIENT') && original.value != null
    ? pricingInput(original.value, next) : ''
  notice.value = ''
}

async function sync(save = false) {
  if (busy.value || (save && !canSave.value)) return
  busy.value = true
  error.value = ''
  notice.value = ''
  const scope = storageScope.value
  try {
    const data = save && saved.value ? await api.update(saved.value, inputValue.value, mode.value) : await api.load()
    if (save && scope === storageScope.value) window.dispatchEvent(new Event('office:pricing-changed'))
    if (!active) return
    saved.value = data
    mode.value = data.pricingMode ?? 'COEFFICIENT'
    draft.value = original.value == null ? '' : pricingInput(original.value, mode.value)
    if (save) notice.value = valueLabel.value + '已保存'
  } catch (cause) {
    if (!active) return
    // 保存超时或版本冲突时不能继续用旧版本提交。
    saved.value = undefined
    error.value = cause instanceof Error && !('request' in cause) ? cause.message : '系数请求失败，请重新加载'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="min-w-0" :class="{ 'border border-line bg-white p-4': !embedded, 'area-controls grow basis-72 text-right': scope === 'workspace' }"
    :aria-label="scope === 'project' ? label : undefined">
    <h2 v-if="!embedded" class="text-sm font-semibold">{{ label }}</h2>
    <p v-if="waitingForDealer" role="status" class="text-sm text-muted">请先由经销商主号在「工作区账号」保存计价方式。</p>
    <form v-else-if="saved" class="flex flex-wrap items-center gap-2" :class="{ 'justify-end': !project }" @submit.prevent="sync(true)">
      <div v-if="project" class="mb-1 basis-full text-xs leading-5 text-muted">
        <p class="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="bg-accent-tint px-2 py-1 font-semibold text-accent-ink">{{ margin ? '除法' : '乘法' }} · 沿用经销区</span>
          <span>下限 {{ pricingLabel(project.workspaceCoefficient, mode) }}</span>
          <span>当前 {{ pricingLabel(project.effectiveCoefficient, mode) }}{{ project.projectCoefficient == null ? '（跟随经销区）' : '' }}</span>
        </p>
        <p v-if="!dirty && project.projectCoefficient != null && project.projectCoefficient < project.workspaceCoefficient" role="status">
          已保留 {{ pricingLabel(project.projectCoefficient, mode) }}，下限降至该值或更低时自动恢复。
        </p>
        <p v-else>{{ margin ? '出厂价 ÷（1 − 毛利率）' : '出厂价 × 系数' }}，留空保存后跟随经销区。</p>
      </div>
      <div v-else role="group" aria-label="经销区计价方式" class="method flex h-9 shrink-0 gap-0.5 bg-bg p-0.5">
        <button type="button" :aria-pressed="!margin" :disabled="busy" @click="selectMode('COEFFICIENT')">
          <span aria-hidden="true">×</span> 乘法
        </button>
        <button type="button" :aria-pressed="margin" :disabled="busy" @click="selectMode('MARGIN')">
          <span aria-hidden="true">÷</span> 除法
        </button>
      </div>
      <label class="relative min-w-0" :class="project ? 'w-32' : 'w-24 @max-[288px]:grow'">
        <span aria-hidden="true" class="pointer-events-none absolute inset-y-0 flex items-center text-sm text-muted"
          :class="margin ? 'right-2.5' : 'left-2.5'">{{ margin ? '%' : '×' }}</span>
        <input v-model="draft" :aria-label="valueLabel" :aria-invalid="!!validation" :disabled="busy" inputmode="decimal"
          class="h-9 w-full border border-line px-2 text-sm font-medium tabular-nums outline-bronze hover:border-accent-line focus-visible:outline-offset-0 aria-invalid:border-red-700"
          :class="margin ? 'pr-7' : 'pl-7'" type="text"
          :placeholder="project ? '跟随经销区' : margin ? '毛利率' : '系数'" @input="notice = ''">
      </label>
      <button type="submit" class="h-9 bg-bronze px-3 text-xs font-medium text-white enabled:hover:bg-accent-ink disabled:bg-accent-tint disabled:text-muted"
        :aria-label="'保存' + valueLabel" :disabled="!canSave">
        {{ busy ? '保存中…' : project ? '保存' + valueLabel : '保存' }}
      </button>
      <button v-if="project && draft" type="button" class="px-1 py-2 text-xs text-accent-ink hover:underline" :disabled="busy"
        @click="draft = ''; notice = ''">跟随经销区</button>
      <p v-if="validation && (draft || mode === saved.pricingMode)" role="alert" class="basis-full text-xs text-red-700">{{ validation }}</p>
      <p v-if="switching" role="status" class="basis-full text-xs text-amber-800">切换后所有项目将跟随本区，原单独设置会清除。已确认报价不变。</p>
      <p v-else-if="notice" role="status" class="basis-full text-xs text-green">{{ notice }}</p>
      <p v-else-if="!saved.pricingMode && !validation" class="basis-full text-xs text-muted">保存后，员工可为负责的项目设置{{ margin ? '毛利率' : '系数' }}。</p>
      <p v-else-if="dirty && !busy && !validation" role="status" class="basis-full text-xs text-muted">
        <template v-if="!project && original != null">当前 {{ pricingLabel(original, mode) }} · 保留项目设置，按较高值计价</template>
        <template v-else>修改尚未保存</template>
      </p>
    </form>
    <p v-else-if="error" role="alert" class="mt-2 text-xs text-red-700">
      {{ error }} <button type="button" class="ml-2 text-accent-ink underline" @click="sync()">重新加载系数</button>
    </p>
    <p v-else role="status" class="mt-2 text-xs text-muted">正在读取{{ label }}…</p>
  </section>
</template>

<style scoped>
input, button[type="submit"], .method { border-radius: 7px !important; }
.method button {
  min-width: 3.5rem;
  border-radius: 5px !important;
  font-size: 0.75rem;
  color: var(--color-muted);
}
.method button:hover { color: var(--color-accent-ink); }
.method button[aria-pressed="true"] {
  background: var(--color-accent);
  color: white;
  font-weight: 600;
}
@container (max-width: 280px) {
  .method button { min-width: 2.25rem; }
  .method button span { display: none; }
  .area-controls button[type="submit"] { padding-inline: 0.5rem; }
}
</style>
