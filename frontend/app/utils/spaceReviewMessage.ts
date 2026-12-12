export interface ConfirmAllReviewFailure {
  spaceId: string
  spaceName: string
  reason: string
}

export interface ConfirmAllReviewSummary {
  confirmed: unknown[]
  failed: ConfirmAllReviewFailure[]
}

const UNCALIBRATED_REASONS = new Set(['请先校准空间的实际尺寸', '图纸比例待校准'])

/**
 * 汇总一键复核结果提示：
 * 1. 合并服务端失败明细与当前画布几何/边界问题（同 spaceId 以服务端为准）；
 * 2. 未校准尺寸统一合并为一条「请先进行空间校准」，避免重复拼接全部空间名称；
 * 3. 边界重叠等其他问题保留逐空间原因，避免在存在重叠空间时误报「全部空间此前已完成复核确认」。
 */
export function formatConfirmAllReviewMessage(
  result: ConfirmAllReviewSummary,
  localProblems: ConfirmAllReviewFailure[] = [],
): string {
  const mergedFailed = new Map<string, ConfirmAllReviewFailure>()
  for (const item of result.failed) {
    mergedFailed.set(item.spaceId, item)
  }
  for (const item of localProblems) {
    if (!mergedFailed.has(item.spaceId)) {
      mergedFailed.set(item.spaceId, item)
    }
  }
  const allFailed = [...mergedFailed.values()]

  const parts: string[] = []
  if (result.confirmed.length) {
    parts.push(`已确认 ${result.confirmed.length} 个空间复核`)
  }
  const hasUncalibrated = allFailed.some(item => UNCALIBRATED_REASONS.has(item.reason))
  const otherFailed = allFailed.filter(item => !UNCALIBRATED_REASONS.has(item.reason))
  if (hasUncalibrated) {
    parts.push('请先进行空间校准')
  }
  if (otherFailed.length) {
    parts.push(`${otherFailed.length} 个无法确认：${otherFailed.map(item => `${item.spaceName || item.spaceId}（${item.reason}）`).join('、')}`)
  }
  return parts.length ? parts.join('；') : '全部空间此前已完成复核确认'
}
