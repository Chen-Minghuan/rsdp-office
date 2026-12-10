import assert from 'node:assert/strict'
import { formatConfirmAllReviewMessage } from '../app/utils/spaceReviewMessage.ts'

assert.equal(
  formatConfirmAllReviewMessage({
    confirmed: [],
    failed: [
      { spaceId: 'Z1', spaceName: '会议室', reason: '请先校准空间的实际尺寸' },
      { spaceId: 'Z2', spaceName: '副总办公室', reason: '请先校准空间的实际尺寸' },
      { spaceId: 'Z3', spaceName: '总经理办公室', reason: '请先校准空间的实际尺寸' },
    ],
  }),
  '请先进行空间校准',
  '全部未校准空间只提示一条「请先进行空间校准」',
)

assert.equal(
  formatConfirmAllReviewMessage({
    confirmed: [],
    failed: [
      { spaceId: 'Z1', spaceName: '会议室', reason: '与「副总办公室」边界重叠，请复核' },
      { spaceId: 'Z2', spaceName: '茶水间', reason: '请先校准空间的实际尺寸' },
      { spaceId: 'Z3', spaceName: '前台', reason: '请先校准空间的实际尺寸' },
    ],
  }),
  '请先进行空间校准；1 个无法确认：会议室（与「副总办公室」边界重叠，请复核）',
  '混合未校准与其他原因时，未校准合并提示，其他原因逐项保留',
)

assert.equal(
  formatConfirmAllReviewMessage({
    confirmed: [{ spaceId: 'Z1' }, { spaceId: 'Z2' }],
    failed: [
      { spaceId: 'Z3', spaceName: '茶水间', reason: '请先校准空间的实际尺寸' },
    ],
  }),
  '已确认 2 个空间复核；请先进行空间校准',
  '部分确认部分未校准时，保留已确认数量并合并未校准提示',
)

assert.equal(
  formatConfirmAllReviewMessage({ confirmed: [], failed: [] }),
  '全部空间此前已完成复核确认',
  '无变更且无失败时保留原幂等提示',
)

assert.equal(
  formatConfirmAllReviewMessage(
    { confirmed: [], failed: [] },
    [
      { spaceId: 'Z1', spaceName: '会议室', reason: '与「副总办公室」边界重叠，请复核' },
      { spaceId: 'Z2', spaceName: '副总办公室', reason: '与「会议室」边界重叠，请复核' },
      { spaceId: 'Z3', spaceName: '总经理办公室', reason: '与「会议室」边界重叠，请复核' },
    ],
  ),
  '3 个无法确认：会议室（与「副总办公室」边界重叠，请复核）、副总办公室（与「会议室」边界重叠，请复核）、总经理办公室（与「会议室」边界重叠，请复核）',
  '服务端未返回失败但本地存在边界重叠时，不得误报全部已确认，必须提示具体重叠原因',
)

assert.equal(
  formatConfirmAllReviewMessage(
    {
      confirmed: [],
      failed: [{ spaceId: 'Z1', spaceName: '会议室', reason: '服务端原因' }],
    },
    [
      { spaceId: 'Z1', spaceName: '会议室', reason: '本地重复原因' },
      { spaceId: 'Z2', spaceName: '茶水间', reason: '图纸比例待校准' },
    ],
  ),
  '请先进行空间校准；1 个无法确认：会议室（服务端原因）',
  '同 spaceId 去重以服务端原因为准，本地未校准原因同样合并为「请先进行空间校准」',
)

console.log('Space review message formatting passed')
