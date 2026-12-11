<script setup lang="ts">
import { useDealerOversightGrants, type DealerOversightGrants } from '~/composables/useDealerOversightGrants'

const props = defineProps<{ workspaceId: string }>()
const { loadGrants, saveGrants } = useDealerOversightGrants(props.workspaceId)
const saved = ref<DealerOversightGrants | null>(null)
const business = ref(false)
const finance = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const changed = computed(() => saved.value && (business.value !== saved.value.businessEnabled
  || finance.value !== saved.value.financeEnabled))

async function sync(save = false) {
  if (busy.value || (save && !changed.value)) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const current = saved.value
    const result = save && current
      ? await saveGrants({ ...current, businessEnabled: business.value, financeEnabled: finance.value })
      : await loadGrants()
    saved.value = result
    business.value = result.businessEnabled
    finance.value = result.financeEnabled
    if (save) notice.value = '监管授权已保存，下次查看项目时生效。'
  } catch (cause) {
    // 网络中断时提交结果可能未知，重新读取服务端状态后才能再次提交。
    error.value = cause instanceof Error ? cause.message : '无法核对监管授权，请重新加载'
  } finally {
    busy.value = false
  }
}

onMounted(() => sync())
</script>

<template>
  <section class="mb-5 border border-line bg-white p-4" aria-label="系统管理员监管授权">
    <h2 class="text-sm font-semibold">系统管理员监管授权</h2>
    <p class="mt-1 text-xs leading-5 text-muted">
      管理员可查看本区人员、小组和项目进度。以下两项默认关闭，可分别授权或撤回，范围涵盖本区所有项目。管理员只能查看，不能修改项目、分工或报价。
    </p>
    <fieldset v-if="saved" class="mt-3 grid gap-3 sm:grid-cols-2" :disabled="busy || !!error">
      <label class="flex items-start gap-2 text-sm">
        <input v-model="business" class="mt-0.5 h-4 w-4 shrink-0 accent-[#8c6a4a]" type="checkbox" aria-label="业务监管">
        <span>业务监管<span class="mt-1 block text-xs text-muted">客户需求备注及各楼层方案确认情况</span></span>
      </label>
      <label class="flex items-start gap-2 text-sm">
        <input v-model="finance" class="mt-0.5 h-4 w-4 shrink-0 accent-[#8c6a4a]" type="checkbox" aria-label="财务监管">
        <span>财务监管<span class="mt-1 block text-xs text-muted">当前已确认报价总额、计价方式与参数、商品预估毛利</span></span>
      </label>
    </fieldset>
    <div class="mt-3 flex flex-wrap items-center gap-3 text-xs">
      <template v-if="error">
        <p class="text-red-700" role="alert">{{ error }}</p>
        <button type="button" class="text-bronze-dark underline" :disabled="busy" @click="sync()">重新加载授权</button>
      </template>
      <template v-else-if="saved">
        <button type="button" class="bg-bronze px-3 py-1.5 text-white disabled:opacity-50"
          :disabled="busy || !changed" @click="sync(true)">
          {{ busy ? '保存中…' : '保存监管授权' }}
        </button>
        <p v-if="changed" class="text-muted">修改尚未保存</p>
        <p v-else-if="notice" class="text-green" role="status">{{ notice }}</p>
      </template>
      <p v-else class="text-muted">正在核对监管授权…</p>
    </div>
  </section>
</template>
