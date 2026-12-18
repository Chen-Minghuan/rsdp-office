import polygonClipping from 'polygon-clipping'
import { ringProblem, ringsOverlap } from './review'

/**
 * GEOM-014 空间轮廓布尔运算（合并/剔除）。
 * ZoneObject.polygon 只支持单外环无孔洞，因此只接受"一个外环、无孔"的结果；
 * 其余情况返回可操作的中文原因，由调用方原样提示，不静默取最大块或丢孔。
 * 输出坐标取整到 0.01（毫米场景即 0.01mm），去掉首尾重复点并过 ringProblem 校验。
 */
export type RingBooleanResult = { ring: Array<[number, number]> } | { problem: string }
export type MultiRingBooleanResult = { rings: Array<Array<[number, number]>> } | { problem: string }

type MultiPolygon = Array<Array<Array<[number, number]>>>

const toMulti = (ring: Array<[number, number]>): MultiPolygon => [[ring]]

/** 取整 + 去连续重复点 + 去闭合尾点；结果不足 3 点视为退化。 */
function normalizeRing(raw: Array<[number, number]>): Array<[number, number]> {
  const rounded = raw.map(([x, y]): [number, number] => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])
  const ring: Array<[number, number]> = []
  for (const point of rounded) {
    const prev = ring.at(-1)
    if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1]) > 0.02) ring.push(point)
  }
  if (ring.length > 1 && Math.hypot(ring[0][0] - ring.at(-1)![0], ring[0][1] - ring.at(-1)![1]) <= 0.02) ring.pop()
  return ring
}

function singleRing(result: MultiPolygon, problems: { empty: string; split: string; hole: string }): RingBooleanResult {
  if (!result.length) return { problem: problems.empty }
  if (result.length > 1) return { problem: problems.split }
  const [polygon] = result
  if (polygon.length > 1) return { problem: problems.hole }
  const ring = normalizeRing(polygon[0])
  if (ring.length < 3) return { problem: problems.empty }
  const problem = ringProblem(ring)
  if (problem) return { problem }
  return { ring }
}

function multiRings(
  result: MultiPolygon,
  problems: { hole: string; allowEmpty?: boolean; empty?: string },
): MultiRingBooleanResult {
  if (!result.length) {
    return problems.allowEmpty ? { rings: [] } : { problem: problems.empty || '结果为空' }
  }
  const rings: Array<Array<[number, number]>> = []
  for (const polygon of result) {
    if (polygon.length > 1) return { problem: problems.hole }
    const ring = normalizeRing(polygon[0])
    if (ring.length < 3) continue
    const problem = ringProblem(ring)
    if (problem) return { problem }
    rings.push(ring)
  }
  if (!rings.length) {
    return problems.allowEmpty ? { rings: [] } : { problem: problems.empty || '结果为空' }
  }
  return { rings }
}

/** 两空间轮廓并集：不相连（分离多块）或形成孔洞时拒绝。 */
export function unionRings(a: Array<[number, number]>, b: Array<[number, number]>): RingBooleanResult {
  if (a.length < 3 || b.length < 3) return { problem: '空间缺少可运算轮廓' }
  return singleRing(polygonClipping.union(toMulti(a), toMulti(b)) as MultiPolygon, {
    empty: '两空间没有可合并的区域',
    split: '两空间不相连，合并后会分成互不相连的多块，当前空间轮廓不支持',
    hole: '合并后轮廓会形成孔洞，当前空间轮廓不支持孔洞',
  })
}

/** 从 a 中剔除 b：剔除完为空、分离成多块或产生孔洞时拒绝。 */
export function subtractRings(a: Array<[number, number]>, b: Array<[number, number]>): RingBooleanResult {
  if (a.length < 3 || b.length < 3) return { problem: '空间缺少可运算轮廓' }
  return singleRing(polygonClipping.difference(toMulti(a), toMulti(b)) as MultiPolygon, {
    empty: '剔除后空间不剩任何区域',
    split: '剔除会把空间分成互不相连的多块，当前空间轮廓不支持',
    hole: '剔除区域完全在空间内部会形成孔洞：请改用「禁放区」标注该区域，或将剔除范围延伸到空间边缘',
  })
}

/** 批量剔除柱形：按当前剩余轮廓逐项判断，无交集直接跳过；有效项全部成功才返回最终轮廓。 */
export function subtractColumnsFromRing(source: Array<[number, number]>, columns: Array<Array<[number, number]>>): RingBooleanResult {
  if (!columns.length) return { problem: '请先绘制要剔除的柱形' }
  let ring = source.map(([x, y]): [number, number] => [x, y])
  for (let index = 0; index < columns.length; index++) {
    const column = columns[index]!
    if (!ringsOverlap(ring, column)) continue
    const result = subtractRings(ring, column)
    if ('problem' in result) return { problem: `第 ${index + 1} 个柱形：${result.problem}` }
    ring = result.ring
  }
  return { ring }
}

/** 多房间共享同一批柱形：无交集一律忽略；没有实际变化返回空修改集，有效房间任一项失败则整批不修改。 */
export function planColumnCutouts(
  zones: Array<{ id: string, name: string, polygon?: Array<[number, number]>, locked?: boolean }>,
  columns: Array<Array<[number, number]>>,
): { changes: Array<{ zoneId: string, ring: Array<[number, number]> }> } | { problem: string } {
  if (!columns.length) return { problem: '请先绘制要剔除的柱形' }
  const changes: Array<{ zoneId: string, ring: Array<[number, number]> }> = []
  for (const zone of zones) {
    if (!zone.polygon?.length) continue
    const overlapping = columns.filter(column => ringsOverlap(zone.polygon!, column))
    if (!overlapping.length) continue
    if (zone.locked) return { problem: `「${zone.name}」已锁定，请先解锁后再剔除柱形` }
    const result = subtractColumnsFromRing(zone.polygon, overlapping)
    if ('problem' in result) return { problem: `「${zone.name}」${result.problem}` }
    changes.push({ zoneId: zone.id, ring: result.ring })
  }
  return { changes }
}

/** 两空间轮廓交集：无重叠或产生孔洞时拒绝；允许多个不相连交集块。 */
export function intersectRings(a: Array<[number, number]>, b: Array<[number, number]>): MultiRingBooleanResult {
  if (a.length < 3 || b.length < 3) return { problem: '空间缺少可运算轮廓' }
  return multiRings(polygonClipping.intersection(toMulti(a), toMulti(b)) as MultiPolygon, {
    allowEmpty: false,
    empty: '两个空间没有重叠区域，无法取交集',
    hole: '交集轮廓会形成孔洞，当前空间轮廓不支持孔洞',
  })
}

/** 从 a 中减去 b（拆分用）：允许结果为空或分离成多个无孔多边形。 */
export function differenceRings(a: Array<[number, number]>, b: Array<[number, number]>): MultiRingBooleanResult {
  if (a.length < 3 || b.length < 3) return { problem: '空间缺少可运算轮廓' }
  return multiRings(polygonClipping.difference(toMulti(a), toMulti(b)) as MultiPolygon, {
    allowEmpty: true,
    hole: '拆分后轮廓会形成孔洞，当前空间轮廓不支持孔洞',
  })
}
