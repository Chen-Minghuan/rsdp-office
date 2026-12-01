<script setup lang="ts">
import type { BundleDisplayItem } from '~/types/productScheme'
import { localProductId } from '~/utils/catalogProductReference'
import { localReferencePrice } from '~/utils/localReferencePrice'

const props = defineProps<{ item: BundleDisplayItem }>()
const isLocal = computed(() => Boolean(localProductId(props.item.rspuId)))
</script>

<template>
  <small v-if="item.available !== false && item.name" class="block text-xs tabular-nums">
    <span v-if="isLocal" class="text-muted">本地商品 · </span>
    <span v-if="item.unitPrice != null" class="font-semibold text-bronze-dark">
      {{ isLocal ? '参考价' : '销售价' }} {{ localReferencePrice(item.unitPrice) }}
    </span>
    <span v-else class="text-muted">价格待补</span>
  </small>
</template>
