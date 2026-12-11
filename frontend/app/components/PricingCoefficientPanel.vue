<script setup lang="ts">
import { usePricingCoefficient, validCoefficient } from '~/composables/usePricingCoefficient'

const props = defineProps<{ scope: 'workspace' | 'project'; targetId: string }>()
const emit = defineEmits<{ saved: [] }>()
// 父组件按登录身份和目标 ID 设置 key。切换时销毁旧表单，迟到的结果不会替换新项目的数据。
const api = usePricingCoefficient(props.scope, props.targetId)
const saved = shallowRef<Awaited<ReturnType<typeof api.load>>>()
const project = computed(() => saved.value && 'projectId' in saved.value ? saved.value : null)
const label = computed(() => props.scope === 'project' ? '项目系数' : '经销区系数')
const original = computed(() => saved.value && 'workspaceId' in saved.value
  ? saved.value.coefficient : project.value?.projectCoefficient ?? null)
const draft = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')
const inputValue = computed(() => draft.value.trim() ? Number(draft.value) : null)
const validation = computed(() => {
  if (!saved.value) return ''
  const value = inputValue.value
  if (value == null) return project.value ? '' : '请输入经销区系数'
  if (!/^(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/.test(draft.value.trim()) || !validCoefficient(value)) {
    return '系数须大于 0 且不超过 100，最多保留 4 位小数'
  }
  if (project.value && value < project.value.workspaceCoefficient) {
    return `项目系数不能低于经销区系数 ${project.value.workspaceCoefficient}`
  }
  return ''
})
const dirty = computed(() => inputValue.value !== original.value)
const canSave = computed(() => saved.value && !busy.value && !validation.value && !error.value && dirty.value)
let active = true
onBeforeUnmount(() => { active = false })
onMounted(() => sync())

async function sync(save = false) {
  if (busy.value || (save && !canSave.value)) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const data = save && saved.value ? await api.update(saved.value, inputValue.value) : await api.load()
    if (!active) return
    saved.value = data
    draft.value = original.value == null ? '' : String(original.value)
    if (save) {
      notice.value = label.value + '已保存'
      window.dispatchEvent(new Event('office:pricing-changed'))
      emit('saved')
    }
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
  <section class="min-w-0 border border-line bg-white p-4" :aria-label="label">
    <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <h2 class="text-sm font-semibold">{{ label }}</h2>
      <span v-if="project" class="text-xs text-muted">
        经销区最低系数 {{ project.workspaceCoefficient }} · 当前生效 {{ project.effectiveCoefficient }}
        <span v-if="project.projectCoefficient == null">（跟随经销区）</span>
      </span>
      <span v-else-if="saved" class="text-xs text-muted">当前生效 {{ original }}</span>
    </div>
    <p v-if="scope === 'workspace'" class="mt-1 text-xs leading-5 text-muted">
      这是本区所有项目的默认系数和下限。调高后，低于新下限的项目会清除单独设置并跟随本区，其余项目保留原设置。已确认报价保持不变。
    </p>
    <p v-else class="mt-1 text-xs leading-5 text-muted">
      项目单价按出厂价乘以生效系数计算。留空保存后跟随经销区。调整系数不影响已确认报价。
    </p>
    <form v-if="saved" class="mt-3 flex flex-wrap items-center gap-2" @submit.prevent="sync(true)">
      <input v-model="draft" :aria-label="label" :aria-invalid="!!validation" :disabled="busy" inputmode="decimal"
        class="w-32 max-w-full border border-line px-2 py-1.5 text-sm tabular-nums outline-bronze"
        type="text" :placeholder="project ? '跟随经销区' : '请输入系数'" @input="notice = ''">
      <button type="submit" class="bg-bronze px-3 py-2 text-xs text-white disabled:opacity-50" :disabled="!canSave">
        {{ busy ? '保存中…' : '保存' + label }}
      </button>
      <button v-if="project && draft" type="button" class="px-1 py-2 text-xs text-accent-ink hover:underline" :disabled="busy"
        @click="draft = ''; notice = ''">跟随经销区</button>
      <p v-if="validation" role="alert" class="text-xs text-red-700">{{ validation }}</p>
      <p v-else-if="dirty && !busy" class="text-xs text-muted">修改尚未保存</p>
      <p v-else-if="notice" role="status" class="text-xs text-green">{{ notice }}</p>
    </form>
    <p v-else-if="error" role="alert" class="mt-2 text-xs text-red-700">
      {{ error }} <button type="button" class="ml-2 text-accent-ink underline" @click="sync()">重新加载系数</button>
    </p>
    <p v-else role="status" class="mt-2 text-xs text-muted">正在读取{{ label }}…</p>
  </section>
</template>
