<template>
  <section class="proposal-book-page" data-testid="proposal-book-page">
    <div class="proposal-book-card">
      <span class="proposal-book-icon"><AppIcon name="note" size="8" /></span>
      <h1>提案册</h1>
      <p>提案册功能敬请期待，后续将在这里展示方案内容。</p>
    </div>
  </section>
</template>

<style scoped>
.proposal-book-page { display: flex; flex: 1; min-height: 100%; padding: 48px 28px; align-items: center; justify-content: center; }
.proposal-book-card { width: min(520px, 100%); padding: 48px 32px; border: 1px solid var(--color-line); border-radius: 16px; background: #fff; text-align: center; }
.proposal-book-icon { display: inline-grid; place-items: center; width: 60px; height: 60px; margin-bottom: 14px; border-radius: 16px; background: var(--color-accent-tint); color: var(--color-accent); }
.proposal-book-card h1 { font-size: 20px; font-weight: 800; letter-spacing: -.02em; }
.proposal-book-card p { margin-top: 10px; font-size: 12px; line-height: 1.7; color: #958d84; }
</style>
