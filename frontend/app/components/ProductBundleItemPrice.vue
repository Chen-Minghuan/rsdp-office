<script setup lang="ts">
import type { BundleDisplayItem } from '~/types/productScheme'
import { localReferencePrice } from '~/utils/localReferencePrice'

defineProps<{ item: BundleDisplayItem }>()
</script>

<template>
  <small v-if="item.available !== false && item.name" class="block text-xs tabular-nums">
    <span v-if="item.unitPrice != null" class="font-semibold text-bronze-dark">
      {{ localReferencePrice(item.unitPrice) }}
    </span>
    <span v-else class="text-muted">价格待补</span>
  </small>
</template>
