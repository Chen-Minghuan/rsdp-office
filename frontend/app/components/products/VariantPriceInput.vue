<script setup lang="ts">
const price = defineModel<number | null>()
defineProps<{
  label: string
  control: string
  source?: { sheet: string, row: number, column: string } | null
}>()

function update(event: Event) {
  const input = event.target as HTMLInputElement
  price.value = input.value ? input.valueAsNumber : null
}
</script>

<template>
  <label class="space-y-1">
    <span class="font-medium">{{ label }}</span>
    <input :value="price ?? ''" :class="control" :aria-label="label" type="number"
      min="0.01" max="9999999999.99" step="0.01" placeholder="待补" @input="update">
    <span v-if="source" class="block text-muted">原表 {{ source.column }}{{ source.row }}</span>
  </label>
</template>
