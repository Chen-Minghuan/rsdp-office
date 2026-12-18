<script setup lang="ts">
withDefaults(defineProps<{ idPrefix: string; minOpacityPercent?: number }>(), { minOpacityPercent: 10 })

const open = defineModel<boolean>('open', { required: true })
const showDimensions = defineModel<boolean>('showDimensions', { required: true })
const showOutline = defineModel<boolean>('showOutline', { required: true })
const showUnderlay = defineModel<boolean>('showUnderlay', { required: true })
const underlayOpacity = defineModel<number>('underlayOpacity', { required: true })
const showToolbarLabels = defineModel<boolean>('showToolbarLabels', { default: true })
const exactMarquee = defineModel<boolean>('exactMarquee', { default: false })
const button = ref<HTMLButtonElement | null>(null)

function closeOnBlur(event: FocusEvent) {
  const group = event.currentTarget as HTMLElement
  if (open.value && !(event.relatedTarget instanceof Node && group.contains(event.relatedTarget))) open.value = false
}
function closeOnEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  open.value = false
  button.value?.focus()
}
</script>

<template>
  <div class="canvas-settings" @focusout="closeOnBlur" @keydown.esc="closeOnEscape">
    <button ref="button" type="button" class="canvas-settings-trigger" :class="{ open }" aria-label="设置"
      :aria-controls="idPrefix + '-settings'" :aria-expanded="open" :data-testid="idPrefix + '-settings-button'" @click="open = !open">
      <span>设置</span>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 2.5H9L5 8Z" fill="currentColor" /></svg>
    </button>
    <div v-if="open" :id="idPrefix + '-settings'" :data-testid="idPrefix + '-settings'" class="canvas-settings-panel">
      <label class="row">
        <span class="label">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></svg>
          显示尺寸
        </span>
        <input v-model="showDimensions" type="checkbox" role="switch" aria-label="显示尺寸">
      </label>
      <label class="row">
        <span class="label"><i class="gap" />房间轮廓</span>
        <input v-model="showOutline" type="checkbox" role="switch" aria-label="房间轮廓">
      </label>
      <label class="row">
        <span class="label"><i class="gap" />原始底图</span>
        <input v-model="showUnderlay" :data-testid="idPrefix + '-toggle'" type="checkbox" role="switch" aria-label="原始底图">
      </label>
      <label class="row">
        <span class="label"><i class="gap" />显示图标注解</span>
        <input v-model="showToolbarLabels" :data-testid="idPrefix + '-toolbar-labels-toggle'" type="checkbox" role="switch" aria-label="显示图标注解">
      </label>
      <label class="row" title="开启后仅选中被选框完整包围的家具；关闭时选框相交即选中">
        <span class="label"><i class="gap" />精确框选</span>
        <input v-model="exactMarquee" :data-testid="idPrefix + '-exact-marquee-toggle'" type="checkbox" role="switch" aria-label="精确框选">
      </label>
      <div class="row opacity">
        <label :for="idPrefix + '-opacity'">底图透明度</label>
        <input :id="idPrefix + '-opacity'" :data-testid="idPrefix + '-opacity'" type="range" :min="minOpacityPercent" max="100" step="5"
          :value="Math.round(underlayOpacity * 100)" @input="underlayOpacity = Number(($event.target as HTMLInputElement).value) / 100">
      </div>
    </div>
  </div>
</template>

<style scoped>
.canvas-settings { position: relative; flex: none; }
.canvas-settings-trigger { display: inline-flex; align-items: center; justify-content: space-between; gap: 18px; min-width: 70px; height: 34px; padding: 0 10px; border: 1px solid var(--color-line); border-radius: 4px; background: #fff; color: #1a1a1a; font-size: 11px; }
.canvas-settings-trigger svg { color: rgb(100, 106, 115); }
.canvas-settings-trigger:hover, .canvas-settings-trigger.open { background: var(--color-accent-tint); }
.canvas-settings-panel { position: absolute; top: calc(100% + 6px); right: 0; z-index: 40; width: 280px; padding: 10px 18px 14px; border: 1px solid var(--color-line); background: #f5f6f8; box-shadow: 0 4px 14px rgb(0 0 0 / 8%); }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 40px; color: #1a1a1a; font-size: 14px; }
.label { display: inline-flex; align-items: center; gap: 12px; }
.gap { display: inline-block; width: 16px; }
.row input[type="checkbox"] { appearance: none; position: relative; width: 34px; height: 18px; margin: 0; border-radius: 9px; background: #c4c6cc; cursor: pointer; transition: background .15s; }
.row input[type="checkbox"]::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform .15s; }
.row input[type="checkbox"]:checked { background: var(--color-accent); }
.row input[type="checkbox"]:checked::after { transform: translateX(16px); }
.opacity { height: 34px; margin-top: 6px; font-size: 10px; color: #8a8d94; }
.opacity input[type="range"] { flex: 1; min-width: 0; max-width: 150px; margin: 0; accent-color: #1a1a1a; cursor: pointer; }
</style>
