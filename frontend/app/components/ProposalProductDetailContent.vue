<script setup lang="ts">
import type { CartItem, Product } from '~/types/office'

type DetailModule = {
  label: string
  product: Product | null
  qty: number
  cartItems: CartItem[]
}

const props = defineProps<{
  module: DetailModule
  canEdit: boolean
  preview: boolean
  description: string
  imageUrl: string
  dimension: string
  unitPrice?: string
  priceLabel?: string
  subtotal: string
  quantityInput: number | string
  quantitySaving: boolean
  quantityError: string
}>()
const emit = defineEmits<{
  'update:quantityInput': [value: number | string]
  save: [quantity: number | string]
  clearError: []
}>()

function updateQuantity(event: Event) {
  const input = event.target as HTMLInputElement
  emit('update:quantityInput', input.value === '' ? '' : input.valueAsNumber)
  emit('clearError')
}
</script>

<template>
  <div class="detail-product-hero">
    <span class="large-product-art">
      <ProductImagePreview v-if="module.product?.imageUrl" :src="imageUrl" :alt="module.label" size="large" />
      <span v-else class="product-no-image">暂无图片</span>
    </span>
    <div>
      <h3>{{ module.label }}</h3>
      <p v-if="description">{{ description }}</p>
    </div>
  </div>
  <dl class="detail-list">
    <div><dt>规格</dt><dd>{{ module.product?.variant || '待补充' }}</dd></div>
    <div><dt>尺寸</dt><dd>{{ dimension }}</dd></div>
    <div>
      <dt>数量</dt>
      <dd>
        <form v-if="canEdit && !preview && module.cartItems.length" class="qty-control" novalidate @submit.prevent="emit('save', quantityInput)">
          <button type="button" aria-label="减少数量" :disabled="quantitySaving || module.qty <= 0" @click="emit('save', module.qty - 1)">−</button>
          <input :value="quantityInput" class="qty-input" type="number" min="0" step="1" inputmode="numeric" aria-label="商品数量" :disabled="quantitySaving" @input="updateQuantity">
          <button type="button" aria-label="增加数量" :disabled="quantitySaving" @click="emit('save', module.qty + 1)">＋</button>
          <button type="submit" class="qty-save" :disabled="quantitySaving || quantityInput === module.qty">{{ quantitySaving ? '保存中…' : '保存' }}</button>
        </form>
        <b v-else>{{ module.qty }}</b>
        <p v-if="quantityError" class="qty-error" role="alert">{{ quantityError }}</p>
        <p v-else-if="quantityInput === 0 && !quantitySaving && module.qty > 0" class="qty-hint">保存为 0 将移除这条商品清单记录。</p>
      </dd>
    </div>
    <div v-if="unitPrice"><dt>{{ priceLabel }}</dt><dd>{{ unitPrice }}</dd></div>
    <div><dt>参考小计</dt><dd class="detail-price">{{ subtotal }}</dd></div>
  </dl>
</template>

<style scoped>
.detail-product-hero{display:flex;gap:16px;padding:16px;border-radius:12px;background:#faf7f2}
.large-product-art{display:grid;place-items:center;width:82px;height:82px;flex:none;overflow:hidden;border-radius:10px;background:#f0e5d7}
.large-product-art :deep(.relative){width:100%;height:100%}
.large-product-art :deep(svg){width:58px;height:58px}
.detail-product-hero h3{font-size:16px;font-weight:800}
.detail-product-hero p{margin-top:5px;color:#8f857b;font-size:11px;line-height:1.6}
.product-no-image{color:#a89b8e;font-size:9px;white-space:nowrap}
.detail-list{display:flex;flex-direction:column;margin-top:18px}
.detail-list>div{display:grid;grid-template-columns:90px minmax(0,1fr);gap:10px;padding:13px 0;border-bottom:1px solid var(--color-line);font-size:12px}
.detail-list dt{color:#968b81}
.detail-list dd{color:#514943;line-height:1.7}
.detail-price{color:var(--color-accent-ink);font-size:17px;font-weight:800}
.qty-control{display:flex;align-items:center;gap:12px}
.qty-control button{width:26px;height:26px;border:1px solid #e3dbd1;border-radius:6px;color:#9a704c}
.qty-control .qty-input{width:96px;min-width:0;padding:3px 6px;border:1px solid var(--color-line);border-radius:6px;text-align:center}
.qty-control .qty-save{width:auto;padding:3px 9px;white-space:nowrap}
.qty-error{margin-top:6px;color:#b42318;font-size:10px}
.qty-hint{margin-top:6px;color:#968c82;font-size:10px}
</style>
