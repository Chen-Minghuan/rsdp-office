import type { CustomerComment, CustomerCommentBlock } from '~/types/office'

export function normalizeCustomerComment(value: unknown): CustomerComment {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { blocks?: unknown }).blocks)) {
    return { version: 1, blocks: [] }
  }
  const blocks: CustomerCommentBlock[] = []
  for (const candidate of (value as { blocks: unknown[] }).blocks) {
    if (!candidate || typeof candidate !== 'object') continue
    const block = candidate as Record<string, unknown>
    if (block.type === 'text') {
      if (typeof block.text !== 'string' || !block.text) continue
      const previous = blocks.at(-1)
      if (previous?.type === 'text') previous.text += block.text
      else blocks.push({ type: 'text', text: block.text })
      continue
    }
    if (block.type !== 'product') continue
    const mentionId = typeof block.mentionId === 'string' ? block.mentionId.trim() : ''
    const productId = typeof block.productId === 'string' ? block.productId.trim() : ''
    const productName = typeof block.productName === 'string' ? block.productName.trim() : ''
    if (!mentionId || !productId || !productName) continue
    blocks.push({ type: 'product', mentionId, productId, productName })
  }
  return { version: 1, blocks }
}

export function hasCustomerComment(value: unknown): boolean {
  return normalizeCustomerComment(value).blocks.some(block => block.type === 'product' || Boolean(block.text.trim()))
}

export function customerCommentMentionNumber(value: unknown, mentionId: string): number | null {
  let number = 0
  for (const block of normalizeCustomerComment(value).blocks) {
    if (block.type !== 'product') continue
    number++
    if (block.mentionId === mentionId) return number
  }
  return null
}
