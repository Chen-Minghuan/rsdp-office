<script setup lang="ts">
const props = withDefaults(defineProps<{
  selectedGrade?: 'S' | 'A' | 'B'
}>(), { selectedGrade: 'A' })

const emit = defineEmits<{
  renderSwatch: [payload: { swatchName: string, swatchColor: string }]
}>()

const aGradeSwatches = [
  { id: 'a-1', name: '米白棉麻', color: '#e8e4dc' },
  { id: 'a-2', name: '浅燕麦色', color: '#c7bfb2' },
  { id: 'a-3', name: '暖沙米灰', color: '#b5aa9a' },
  { id: 'a-4', name: '浅驼灰麻', color: '#a69682' },
  { id: 'a-5', name: '胡桃棕麻', color: '#6b5d50' },
  { id: 'a-6', name: '深褐灰麻', color: '#7a6d62' },
  { id: 'a-7', name: '炭灰亚麻', color: '#4a4542' },
  { id: 'a-8', name: '曜石黑麻', color: '#2f2d2c' },
]

const selectedSwatchId = ref('a-1')
const expandedGroups = ref<Record<string, boolean>>({})
const showRenderNotice = ref(false)

function toggleGroup(key: string) {
  expandedGroups.value = { ...expandedGroups.value, [key]: !expandedGroups.value[key] }
}

const activeSwatch = computed(() =>
  aGradeSwatches.find(item => item.id === selectedSwatchId.value) || null,
)
const activeSwatchName = computed(() => activeSwatch.value?.name || '占位面料')

function onRenderSelected() {
  showRenderNotice.value = true
  emit('renderSwatch', {
    swatchName: activeSwatchName.value,
    swatchColor: activeSwatch.value?.color || '#c7bfb2',
  })
}
</script>

<template>
  <section class="min-w-0 border-t border-line pt-5" aria-labelledby="catalog-product-materials">
    <div class="flex items-center gap-2">
      <span class="h-4 w-1 shrink-0 bg-accent" aria-hidden="true" />
      <h2 id="catalog-product-materials" class="text-sm font-bold text-ink">材质 / 饰面选择</h2>
    </div>

    <div class="mt-4 grid grid-cols-[72px_minmax(0,1fr)] items-start gap-3">
      <span class="pt-1 text-xs font-medium text-ink">面料饰面</span>

      <div class="min-w-0 space-y-4">
        <div class="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-3">
          <div class="text-[11px] leading-4 text-muted">
            <div class="font-medium text-ink">原厂 · A级布</div>
            <div>棉麻</div>
          </div>
          <div class="min-w-0">
            <div class="grid grid-cols-4 gap-2 sm:w-fit">
              <button
                v-for="swatch in aGradeSwatches"
                :key="swatch.id"
                type="button"
                class="relative grid size-9 place-items-center border bg-white p-0.5 transition"
                :class="selectedSwatchId === swatch.id ? 'border-accent ring-1 ring-inset ring-accent' : 'border-line hover:border-accent-line'"
                :aria-label="swatch.name"
                :title="swatch.name"
                :aria-pressed="selectedSwatchId === swatch.id"
                @click="selectedSwatchId = swatch.id"
              >
                <span class="block h-full w-full" :style="{ backgroundColor: swatch.color }" />
              </button>
            </div>
            <button
              type="button"
              class="mt-1.5 text-[11px] text-muted transition hover:text-accent-ink"
              @click="toggleGroup('a')"
            >
              {{ expandedGroups.a ? '收起色卡' : '展开全部 48 色' }}
            </button>
            <p v-if="expandedGroups.a" class="mt-1 text-[11px] text-muted">
              当前已选：{{ activeSwatchName }}（完整色卡待接入材质库）
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-3 pt-1">
          <p v-if="showRenderNotice" role="status" class="text-[11px] text-accent-ink">
            材质渲染功能开发中，当前为前端样式预览
          </p>
          <button
            type="button"
            class="inline-flex min-h-9 items-center justify-center bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-ink"
            @click="onRenderSelected"
          >
            AI 渲染所选面料
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
