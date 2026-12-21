<template>
  <section class="product-canvas-page" data-testid="product-canvas-page">
    <div class="product-canvas-card">
      <span class="product-canvas-icon"><AppIcon name="cube" size="8" /></span>
      <h1>产品画布</h1>
      <p>产品画布功能敬请期待，后续将在这里展示家具排版与商品方案。</p>
    </div>
  </section>
</template>

<style scoped>
.product-canvas-page { display: flex; flex: 1; min-height: 100%; padding: 48px 28px; align-items: center; justify-content: center; }
.product-canvas-card { width: min(520px, 100%); padding: 48px 32px; border: 1px solid var(--color-line); border-radius: 16px; background: #fff; text-align: center; }
.product-canvas-icon { display: inline-grid; place-items: center; width: 60px; height: 60px; margin-bottom: 14px; border-radius: 16px; background: var(--color-accent-tint); color: var(--color-accent); }
.product-canvas-card h1 { font-size: 20px; font-weight: 800; letter-spacing: -.02em; }
.product-canvas-card p { margin-top: 10px; font-size: 12px; line-height: 1.7; color: #958d84; }
</style>
