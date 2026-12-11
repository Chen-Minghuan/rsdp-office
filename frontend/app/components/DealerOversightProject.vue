<script setup lang="ts">
import type { OversightProjectDetail } from '~/composables/useDealerOversight'

const props = defineProps<{ project: OversightProjectDetail }>()
const quotation = computed(() => props.project.finance?.quotation)
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 2 })
const date = (value: string) => value.replace('T', ' ').slice(0, 16)
</script>

<template>
  <div class="grid min-w-0 gap-4 break-all bg-bg p-4 text-sm leading-6">
    <section>
      <h4 class="font-semibold">项目成员 · {{ project.members.length }}</h4>
      <ul v-if="project.members.length" class="mt-2 flex flex-wrap gap-2">
        <li v-for="member in project.members" :key="member.userId" class="border border-line bg-white px-2 py-1">
          {{ member.displayName }} <span class="ml-1 text-xs text-muted">{{ member.factorySales ? '厂家业务员' : member.role === 'LEADER' ? '项目负责人' : '项目协作者' }}</span>
        </li>
      </ul>
      <p v-else class="text-muted">暂无成员</p>
    </section>
    <div class="grid gap-4 border-t border-line pt-4 @3xl:grid-cols-2">
      <section class="min-w-0">
        <h4 class="mb-2 font-semibold">业务资料</h4>
        <p v-if="!project.business" class="text-muted">经销商未授权查看业务资料</p>
        <template v-else>
          <p class="text-xs text-muted">客户需求</p>
          <p class="mt-1 mb-3 whitespace-pre-wrap">{{ project.business.customerRequirements || '暂无需求备注' }}</p>
          <p class="text-xs text-muted">楼层方案</p>
          <ul v-if="project.business.floors.length" class="mt-1">
            <li v-for="floor in project.business.floors" :key="floor.name" class="flex flex-wrap justify-between gap-x-3">
              {{ floor.name }}
              <span :class="floor.confirmedAt ? 'text-green' : 'text-muted'">{{ floor.confirmedAt ? '已确认 · ' + date(floor.confirmedAt) : '暂无确认记录' }}</span>
            </li>
          </ul>
          <p v-else>暂无楼层</p>
        </template>
      </section>
      <section class="min-w-0">
        <h4 class="mb-2 font-semibold">财务资料</h4>
        <p v-if="!project.finance" class="text-muted">经销商未授权查看财务资料</p>
        <p v-else-if="!quotation" class="text-muted">暂无已确认报价</p>
        <template v-else>
          <p class="mb-1 text-xs text-muted">已确认报价 · 第 {{ quotation.revision }} 版 · {{ date(quotation.createdAt) }}</p>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt>报价总额</dt><dd class="text-right font-semibold tabular-nums">{{ currency.format(quotation.totalAmount) }}</dd>
            <dt>{{ quotation.pricingMode === 'MARGIN' ? '计价毛利率' : '报价系数' }}</dt>
            <dd class="text-right">{{ quotation.pricingMode === 'MARGIN' ? percent.format(quotation.pricingValue) : quotation.pricingValue }}</dd>
            <dt>预估商品毛利</dt>
            <dd class="text-right tabular-nums">{{ quotation.productGrossProfit == null ? '暂无完整成本数据' : currency.format(quotation.productGrossProfit) }}</dd>
          </dl>
          <p class="mt-2 text-xs leading-5 text-muted">商品毛利按报价单中商品的单价与出厂价之差乘数量汇总，不含附加费用。</p>
        </template>
      </section>
    </div>
  </div>
</template>
