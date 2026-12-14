<script setup lang="ts">
defineProps<{ projectId: string; projectName: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="project-pricing-title"
      class="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-xl border border-line bg-white p-0 text-ink shadow-panel backdrop:bg-black/35"
      @click.self="dialog?.close()" @close="emit('close')">
      <div class="p-5">
        <header class="mb-4 flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h2 id="project-pricing-title" class="text-base font-semibold">项目系数</h2>
            <p class="mt-1 break-words text-sm text-muted">{{ projectName }}</p>
          </div>
          <button type="button" aria-label="关闭项目系数" class="shrink-0 rounded-md p-1 text-muted hover:bg-cream focus-visible:ring-2 focus-visible:ring-bronze"
            @click="dialog?.close()"><AppIcon name="close" size="4" /></button>
        </header>
        <PricingCoefficientPanel scope="project" :target-id="projectId" embedded />
      </div>
    </dialog>
  </Teleport>
</template>
