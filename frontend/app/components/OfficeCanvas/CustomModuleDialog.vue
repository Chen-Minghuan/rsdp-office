<script setup lang="ts">
import type { CustomOfficeModule } from '~/types/officeModule'
import { furnitureById, furnitureCatalogTemplates, furnitureCategories } from '~/utils/manualFurniture'

const props = defineProps<{ module?: CustomOfficeModule | null; sourceId: string; widthMm: number; depthMm: number }>()
const emit = defineEmits<{ close: []; saved: [module: CustomOfficeModule] }>()
const store = useOfficeStore()
const name = ref(props.module?.name || '')
const glyphId = ref(props.module?.glyphTemplateId || props.sourceId)
const width = ref(props.module?.widthMm || props.widthMm)
const depth = ref(props.module?.depthMm || props.depthMm)
const height = ref<number | ''>(props.module?.heightMm ?? furnitureById.get(props.sourceId)?.heightMm ?? '')
const error = ref('')
const source = computed(() => furnitureById.get(glyphId.value))
const glyphGroups = furnitureCategories
  .map(category => ({ category, templates: furnitureCatalogTemplates.filter(template => template.category === category) }))
  .filter(group => group.templates.length)
const glyphOpen = ref(false)
function chooseGlyph(id: string) {
  glyphId.value = id
  glyphOpen.value = false
}
function closeOnEscape() {
  if (glyphOpen.value) { glyphOpen.value = false; return }
  emit('close')
}
watch([name, glyphId, width, depth, height], () => { error.value = '' })
watch(glyphId, id => {
  const template = furnitureById.get(id)
  if (template) { width.value = template.widthMm; depth.value = template.depthMm; height.value = template.heightMm ?? '' }
})
function save() {
  const result = store.saveCustomModule({ name: name.value, glyphTemplateId: glyphId.value,
    widthMm: width.value, depthMm: depth.value, ...(height.value === '' ? {} : { heightMm: height.value }) }, props.module?.id)
  if (typeof result === 'string') { error.value = result; return }
  emit('saved', result)
}
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 bg-black/30 grid place-items-center p-4" @keydown.esc.stop.prevent="closeOnEscape">
      <section role="dialog" aria-modal="true" :aria-label="module ? '编辑单位模块' : '新增单位模块'" class="bg-white rounded-2xl shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto p-5">
        <div class="flex items-center justify-between mb-4"><h2 class="text-lg font-bold">{{ module ? '编辑单位模块' : '新增单位模块' }}</h2><button aria-label="关闭模块窗口" class="p-2" @click="emit('close')">×</button></div>
        <form novalidate class="flex flex-col gap-3" @submit.prevent="save">
          <label class="text-xs">模块名称<input v-model="name" autofocus maxlength="60" aria-label="自定义模块名称" class="block w-full mt-1 h-9 border border-line rounded-lg px-2"></label>
          <div class="relative text-xs">
            <span>家具图例</span>
            <button type="button" :aria-expanded="glyphOpen" aria-label="自定义模块图例" class="mt-1 flex w-full h-9 items-center justify-between border border-line rounded-lg px-2 bg-white text-left" @click="glyphOpen = !glyphOpen">
              <span class="truncate">{{ source ? `${source.category} · ${source.name}` : '请选择家具图例' }}</span>
              <AppIcon name="chevronDown" size="3" :class="['flex-none text-muted transition-transform', glyphOpen ? 'rotate-180' : '']" />
            </button>
            <template v-if="glyphOpen">
              <div class="fixed inset-0 z-10" @click="glyphOpen = false"></div>
              <div role="group" aria-label="家具图例分类" class="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-lg border border-line bg-white shadow-lg">
                <details v-for="(group, index) in glyphGroups" :key="group.category" :open="index === 0" class="border-b border-line last:border-b-0">
                  <summary class="cursor-pointer px-2 py-1.5 text-[11px] font-semibold text-[#5b5751] hover:bg-[#faf9f7]">{{ group.category }} <span class="text-[10px] font-normal text-muted">{{ group.templates.length }} 款</span></summary>
                  <div class="pb-1">
                    <button v-for="template in group.templates" :key="template.id" type="button" :aria-pressed="glyphId === template.id" :class="['block w-full px-3 py-1.5 text-left text-[11px]', glyphId === template.id ? 'bg-[#f7f0e8] font-semibold text-bronze' : 'hover:bg-[#faf9f7]']" @click="chooseGlyph(template.id)">{{ template.name }}</button>
                  </div>
                </details>
              </div>
            </template>
          </div>
          <div class="h-24 bg-[#faf9f7] rounded-lg p-2"><OfficeCanvasFurniturePreview :template-id="glyphId" :width-mm="Number(width) >= 10 ? Number(width) : source?.widthMm" :depth-mm="Number(depth) >= 10 ? Number(depth) : source?.depthMm" thumbnail /></div>
          <div class="grid grid-cols-2 gap-3">
            <label class="text-xs">宽度（毫米）<input v-model.number="width" aria-label="自定义模块宽度（毫米）" type="number" min="10" step="any" class="w-full mt-1 h-9 border border-line rounded-lg px-2"></label>
            <label class="text-xs">进深（毫米）<input v-model.number="depth" aria-label="自定义模块进深（毫米）" type="number" min="10" step="any" class="w-full mt-1 h-9 border border-line rounded-lg px-2"></label>
          </div>
          <label class="text-xs">高度（毫米，选填）<input v-model.number="height" aria-label="自定义模块高度（毫米）" type="number" min="1" step="any" class="w-full mt-1 h-9 border border-line rounded-lg px-2"></label>
          <p class="text-[11px] text-muted">自定义模块保存在当前浏览器。保存或修改目录不会改动已放置的家具。</p>
          <p v-if="error" role="alert" class="text-xs text-red-600">{{ error }}</p>
          <div class="flex justify-end gap-2 mt-1"><button type="button" class="px-4 py-2 border border-line rounded-lg text-xs" @click="emit('close')">取消</button><button type="submit" class="px-4 py-2 bg-bronze text-white rounded-lg text-xs">保存模块</button></div>
        </form>
      </section>
    </div>
  </Teleport>
</template>
