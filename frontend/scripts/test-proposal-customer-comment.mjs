import assert from 'node:assert/strict'

const comment = await import('../app/utils/proposalCustomerComment.ts').catch(() => null)
assert.ok(comment, '应提供项目清单客户批注数据规则')

const { hasCustomerComment, customerCommentMentionNumber, normalizeCustomerComment } = comment
assert.equal(typeof normalizeCustomerComment, 'function')
assert.equal(typeof hasCustomerComment, 'function')
assert.equal(typeof customerCommentMentionNumber, 'function')

const normalized = normalizeCustomerComment({
  version: 1,
  blocks: [
    { type: 'text', text: '请先核对' },
    { type: 'text', text: '这两件商品。' },
    { type: 'product', mentionId: 'mention-1', productId: 'SKU-DESK', productName: '单人位职员桌' },
    { type: 'text', text: ' 换成白色；' },
    { type: 'product', mentionId: 'mention-2', productId: 'SKU-DESK', productName: '单人位职员桌' },
    { type: 'text', text: ' 再核对尺寸。' },
  ],
})
assert.deepEqual(normalized, {
  version: 1,
  blocks: [
    { type: 'text', text: '请先核对这两件商品。' },
    { type: 'product', mentionId: 'mention-1', productId: 'SKU-DESK', productName: '单人位职员桌' },
    { type: 'text', text: ' 换成白色；' },
    { type: 'product', mentionId: 'mention-2', productId: 'SKU-DESK', productName: '单人位职员桌' },
    { type: 'text', text: ' 再核对尺寸。' },
  ],
}, '相邻普通文字应合并，同一商品的两次独立引用必须保留')
assert.equal(customerCommentMentionNumber(normalized, 'mention-1'), 1)
assert.equal(customerCommentMentionNumber(normalized, 'mention-2'), 2)
assert.equal(customerCommentMentionNumber(normalized, 'missing'), null, '不存在的引用不得生成编号')

const afterDeletion = normalizeCustomerComment({ version: 1, blocks: normalized.blocks.slice(2) })
assert.equal(customerCommentMentionNumber(afterDeletion, 'mention-2'), 1, '删除前一个引用后应按当前顺序重新编号')

assert.equal(hasCustomerComment(normalizeCustomerComment(null)), false)
assert.equal(hasCustomerComment(normalizeCustomerComment({ version: 1, blocks: [{ type: 'text', text: '  \n' }] })), false,
  '只有空白字符时应视为空批注')
assert.equal(hasCustomerComment(normalizeCustomerComment({ version: 1, blocks: [{ type: 'text', text: ' 客户意见 ' }] })), true)
assert.equal(hasCustomerComment(normalizeCustomerComment({
  version: 1,
  blocks: [{ type: 'product', mentionId: 'mention-3', productId: 'SKU-CHAIR', productName: '办公椅' }],
})), true, '只有商品引用也属于有效批注')

assert.deepEqual(normalizeCustomerComment({
  version: 1,
  blocks: [
    { type: 'product', mentionId: '', productId: 'SKU-DESK', productName: '缺少引用ID' },
    { type: 'product', mentionId: 'mention-4', productId: '', productName: '缺少规格ID' },
    { type: 'product', mentionId: 'mention-5', productId: 'SKU-DESK', productName: '' },
    { type: 'text', text: 42 },
    { type: 'unknown', text: '不应保留' },
  ],
}), { version: 1, blocks: [] }, '无法识别或缺少关键字段的块不得进入保存数据')

console.log('Proposal customer comment passed: normalization, empty state, duplicate mentions and numbering')
