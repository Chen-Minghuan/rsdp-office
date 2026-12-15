<script setup lang="ts">
defineProps<{ title: string; submitLabel: string; busy: boolean; error: string; destructive?: boolean }>()
const emit = defineEmits<{ close: []; submit: [] }>()
const titleId = useId()
const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" :aria-labelledby="titleId"
      class="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-[420px] overflow-y-auto bg-white p-0 text-ink backdrop:bg-slate-950/30"
      @cancel="busy && $event.preventDefault()" @close="emit('close')">
      <form autocomplete="off" class="p-5 sm:p-6" @submit.prevent="emit('submit')">
        <header class="mb-5 flex items-center justify-between gap-3">
          <h2 :id="titleId" class="text-lg font-semibold">{{ title }}</h2>
          <button type="button" aria-label="关闭" :disabled="busy" class="p-1.5 text-muted hover:bg-bg hover:text-ink" @click="dialog?.close()">
            <AppIcon name="close" size="4.5" />
          </button>
        </header>
        <fieldset :disabled="busy" class="grid min-w-0 gap-4 text-sm">
          <slot />
        </fieldset>
        <p v-if="error" role="alert" class="mt-3 text-sm text-red-700">{{ error }}</p>
        <footer class="mt-6 flex justify-end gap-2.5 text-sm font-medium">
          <button type="button" class="h-10 border border-line px-5 hover:bg-bg" :disabled="busy" @click="dialog?.close()">取消</button>
          <button type="submit" class="h-10 px-5 text-white disabled:opacity-60" :disabled="busy"
            :class="destructive ? 'bg-red-700 hover:bg-red-800' : 'bg-accent hover:bg-accent-ink'">
            {{ busy ? '提交中…' : submitLabel }}
          </button>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog { border-radius: 16px !important; }
button, :slotted(input) { border-radius: 8px !important; }
:slotted(input) {
  display: block;
  width: 100%;
  height: 2.625rem;
  margin-top: 0.5rem;
  padding-inline: 0.75rem;
  border: 1px solid var(--color-line);
}
:slotted(input:focus) { outline-offset: 0; }
</style>
