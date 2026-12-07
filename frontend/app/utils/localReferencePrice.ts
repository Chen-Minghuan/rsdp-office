const priceFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function localReferencePrice(amount?: number | null) {
  if (amount == null) return '价格待补'
  return `¥ ${priceFormat.format(amount)}`
}
