<script setup lang="ts">
defineProps<{
  title: string
  message: string
}>()

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-16" @click.self="emit('close')">
      <section
        role="dialog"
        aria-modal="true"
        :aria-label="title"
        data-testid="proposal-csv-success-dialog"
        class="w-full max-w-2xl border border-line bg-white"
        @keydown.esc="emit('close')"
      >
        <header class="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 class="text-base font-semibold">{{ title }}</h2>
          <button type="button" class="grid h-8 w-8 place-items-center text-xl leading-none text-muted hover:text-ink" aria-label="关闭" @click="emit('close')">×</button>
        </header>
        <div class="flex flex-col items-center gap-4 px-6 py-14">
          <span class="grid h-10 w-10 place-items-center rounded-full border border-ink text-ink" aria-hidden="true">✓</span>
          <p class="text-base font-medium">{{ message }}</p>
        </div>
      </section>
    </div>
  </Teleport>
</template>
