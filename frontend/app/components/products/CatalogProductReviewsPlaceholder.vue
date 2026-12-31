<script setup lang="ts">
const ratingRows = [
  { star: 5, count: 8, pct: 67 },
  { star: 4, count: 3, pct: 25 },
  { star: 3, count: 1, pct: 8 },
  { star: 2, count: 0, pct: 0 },
  { star: 1, count: 0, pct: 0 },
]

const sampleReviews = [
  {
    id: 'rev-1',
    author: '郑**',
    time: '1个月前',
    content: '整体尺寸与方案匹配度高，做工平整，日常办公与会客使用体验稳定。',
  },
  {
    id: 'rev-2',
    author: '林**',
    time: '2个月前',
    content: '面料质感接近色卡，安装后没有明显色差，客户验收一次通过。',
  },
]

const showWriteNotice = ref(false)
</script>

<template>
  <section class="mt-7 border-t border-line pt-6" aria-labelledby="catalog-product-reviews" data-testid="catalog-reviews-section">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <span class="h-4 w-1 shrink-0 bg-accent" aria-hidden="true" />
        <h2 id="catalog-product-reviews" class="text-sm font-bold text-ink">用户评价</h2>
        <span class="text-xs text-muted tabular-nums">12 条</span>
      </div>
      <button
        type="button"
        class="inline-flex size-7 items-center justify-center border border-transparent text-muted transition hover:border-line hover:text-accent-ink"
        aria-label="写评价"
        title="写评价"
        @click="showWriteNotice = !showWriteNotice"
      >
        <AppIcon name="pencil" size="3.5" aria-hidden="true" />
      </button>
    </div>

    <p v-if="showWriteNotice" role="status" class="mt-2 text-xs text-accent-ink">
      评价提交功能开发中，当前为前端样式预览
    </p>

    <div class="mt-4 flex flex-col gap-5 sm:flex-row sm:items-center sm:gap-10">
      <div class="flex shrink-0 items-center gap-3">
        <span class="text-3xl font-bold tracking-tight text-ink tabular-nums">4.5</span>
        <div class="flex items-center gap-0.5 text-sm" aria-label="4.5 星">
          <span v-for="n in 4" :key="`full-${n}`" class="text-amber-500">★</span>
          <span class="text-amber-500/40">★</span>
        </div>
      </div>

      <ul class="w-full max-w-md space-y-1.5 text-[11px] text-muted">
        <li v-for="row in ratingRows" :key="row.star" class="flex items-center gap-2.5">
          <span class="w-7 shrink-0 tabular-nums">{{ row.star }} 星</span>
          <span class="relative h-1.5 flex-1 overflow-hidden bg-bg">
            <span class="block h-full bg-amber-500" :style="{ width: `${row.pct}%` }" />
          </span>
          <span class="w-5 shrink-0 text-right tabular-nums">{{ row.count }}</span>
        </li>
      </ul>
    </div>

    <ul class="mt-5 divide-y divide-line border-t border-line">
      <li v-for="review in sampleReviews" :key="review.id" class="py-3.5">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="font-semibold text-ink">{{ review.author }}</span>
          <span class="text-muted">{{ review.time }}</span>
        </div>
        <p class="mt-1.5 text-xs leading-5 text-muted">{{ review.content }}</p>
      </li>
    </ul>
  </section>
</template>
