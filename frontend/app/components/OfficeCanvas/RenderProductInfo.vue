<script setup lang="ts">
import type { SnapshotProduct } from '~/utils/renderProductHotspots'
import { sameOriginAssetUrl } from '~/utils/apiBase'

const props = defineProps<{ products: SnapshotProduct[]; selected?: SnapshotProduct }>()
defineEmits<{ select: [id: string]; close: [] }>()
const failedImage = ref(false)
watch(() => props.selected?.imageUrl, () => { failedImage.value = false })
</script>

<template>
  <aside class="product-panel" data-testid="render-product-panel" :aria-label="selected ? '商品信息' : '商品清单'">
    <div class="panel-title">
      <strong>{{ selected ? '商品信息' : `商品清单 · ${products.length} 件` }}</strong>
      <button type="button" aria-label="关闭商品面板" @click="$emit('close')">×</button>
    </div>
    <template v-if="selected">
      <img v-if="selected.imageUrl && !failedImage" :src="sameOriginAssetUrl(selected.imageUrl)" :alt="selected.name" @error="failedImage = true">
      <div v-else class="placeholder">暂无商品图片</div>
      <h3>{{ selected.name }}</h3>
      <p>{{ selected.instance }} · {{ selected.code }}　方案同款 {{ selected.quantity }} 件</p>
      <p>位置：{{ selected.location }}　商品外观审核：{{ selected.appearance }}</p>
      <p v-if="selected.candidate" class="warning">位置或实例对应关系待核对</p>
      <p v-if="selected.reason">{{ selected.reason }}</p>
      <dl>
        <dt>规格型号</dt><dd>{{ selected.variant }}</dd>
        <template v-for="(label, index) in ['宽度', '深度', '高度']" :key="label">
          <dt>{{ label }}</dt><dd>{{ selected.dimensions[index] }}</dd>
        </template>
      </dl>
      <p>生图时的商品快照{{ selected.box ? '' : selected.pending ? ' · 定位中' : ' · 未可靠定位' }}</p>
      <button type="button" class="list-link" @click="$emit('select', '')">查看全部商品</button>
    </template>
    <template v-else>
      <button v-for="product in products" :key="product.id" type="button" class="list-row" @click="$emit('select', product.id)">
        <b>{{ product.instance }}</b><span>{{ product.name }}</span>
        <small :class="{ warning: product.candidate }">{{ product.location }}<template v-if="product.reason"><br>{{ product.reason }}</template></small>
      </button>
    </template>
  </aside>
</template>

<style scoped>
.product-panel{position:absolute;right:12px;top:12px;width:min(270px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;overscroll-behavior:contain;background:white;padding:14px 16px;border-radius:12px;box-shadow:0 8px 30px #30200e30;font-size:13px;color:var(--color-ink)}
.panel-title,.list-row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.panel-title button{font-size:21px;width:28px;line-height:28px}
img,.placeholder{display:grid;place-items:center;width:100%;height:140px;object-fit:contain;margin:10px 0;background:#faf8f5;border-radius:8px}
h3{font-weight:700;font-size:15px;margin-bottom:4px}
p,dt,small,.placeholder{color:var(--color-muted);font-size:12px}
dl{display:grid;grid-template-columns:65px 1fr;gap:7px;margin:14px 0;padding:12px 0;border-block:1px solid var(--color-line)}
.list-link,.list-row{width:100%;padding:10px 0;text-align:left}
.list-row{border-bottom:1px solid var(--color-line)}
.list-row span{flex:1}
.warning{color:#ac540d}
.list-link,.list-row b,button:hover{color:#946537}
</style>
