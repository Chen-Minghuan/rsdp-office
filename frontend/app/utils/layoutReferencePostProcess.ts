import type { LayoutReference, LayoutReferenceMark } from '~/types/layoutPlanning'
import type { FurnitureObject, ZoneObject } from '~/types/office'
import { furnitureById } from '~/utils/manualFurniture'
import { furnitureIntersects } from '~/utils/meetingFurnitureCollision'
import { rotatedFurnitureFootprint } from '~/utils/layoutConstraints'
import { referenceFurniture } from '~/utils/mixedLayout'
import { pointInsideLayoutPolygon } from '~/utils/layoutReference'

/** 轻量确定性去重叠：最多 4 轮微调轻度重叠（≤220mm），椅子优先沿椅背/背离桌子方向退让。 */
export function resolveReferenceMarkOverlaps(
  marks: LayoutReferenceMark[],
  crop: LayoutReference['crop'],
  zone: Pick<ZoneObject, 'id' | 'polygon'>,
): LayoutReferenceMark[] {
  const result = marks.map(mark => ({ ...mark }))
  if (result.length < 2 || crop.w <= 0 || crop.h <= 0) return result
  const items: Array<FurnitureObject | null> = result.map((mark, index) =>
    referenceFurniture(mark, crop, zone.id, `ref-resolve-${index}`))
  const initialCenters = items.map(item => item ? [item.x + item.w / 2, item.y + item.h / 2] as const : null)
  const polygon = zone.polygon && zone.polygon.length >= 3 ? zone.polygon : null

  const canShift = (index: number, dx: number, dy: number, maxTotal: number): boolean => {
    const item = items[index], start = initialCenters[index]
    if (!item || !start) return false
    const nx = item.x + item.w / 2 + dx
    const ny = item.y + item.h / 2 + dy
    if (Math.hypot(nx - start[0], ny - start[1]) > maxTotal) return false
    return !polygon || pointInsideLayoutPolygon(nx, ny, polygon, 20)
  }

  for (let round = 0; round < 4; round++) {
    let moved = false
    for (let i = 0; i < items.length; i++) {
      const a = items[i]
      if (!a) continue
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j]
        if (!b || !furnitureIntersects(a, b)) continue
        const fa = rotatedFurnitureFootprint(a), fb = rotatedFurnitureFootprint(b)
        const overlapX = Math.min(fa.x + fa.w, fb.x + fb.w) - Math.max(fa.x, fb.x)
        const overlapY = Math.min(fa.y + fa.h, fb.y + fb.h) - Math.max(fa.y, fb.y)
        if (overlapX <= 0 || overlapY <= 0) continue
        const minOverlap = Math.min(overlapX, overlapY)
        if (minOverlap > 220) continue
        const aChair = furnitureById.get(a.furnitureTemplateId || '')?.kind === 'chair'
        const bChair = furnitureById.get(b.furnitureTemplateId || '')?.kind === 'chair'
        const acx = a.x + a.w / 2, acy = a.y + a.h / 2
        const bcx = b.x + b.w / 2, bcy = b.y + b.h / 2

        if (aChair !== bChair) {
          const chairIdx = aChair ? i : j
          const chair = aChair ? a : b
          const deskCx = aChair ? bcx : acx, deskCy = aChair ? bcy : acy
          const chCx = aChair ? acx : bcx, chCy = aChair ? acy : bcy
          const templateId = chair.furnitureTemplateId || ''
          const isRefChair = !!furnitureById.get(templateId)?.reference
          const rad = chair.rotation * Math.PI / 180
          // 椅背局部方向：通用椅子朝画布 +y (0,1)，reference 椅子朝 -y (0,-1)
          const backSign = isRefChair ? -1 : 1
          let vx = -Math.sin(rad) * backSign
          let vy = Math.cos(rad) * backSign
          const awayX = chCx - deskCx, awayY = chCy - deskCy
          const awayLen = Math.hypot(awayX, awayY)
          if (awayLen > 1 && vx * awayX + vy * awayY < 0) {
            vx = awayX / awayLen
            vy = awayY / awayLen
          }
          const push = Math.min(220, minOverlap + 12)
          const dx = vx * push, dy = vy * push
          if (canShift(chairIdx, dx, dy, 220)) {
            chair.x += dx
            chair.y += dy
            moved = true
          }
          continue
        }

        const pushHalf = minOverlap / 2 + 6
        let dx = 0, dy = 0
        if (overlapX <= overlapY) {
          dx = (acx <= bcx ? -1 : 1) * pushHalf
        } else {
          dy = (acy <= bcy ? -1 : 1) * pushHalf
        }
        const shiftA = canShift(i, dx, dy, 200)
        const shiftB = canShift(j, -dx, -dy, 200)
        if (shiftA) { a.x += dx; a.y += dy; moved = true }
        if (shiftB) { b.x -= dx; b.y -= dy; moved = true }
      }
    }
    if (!moved) break
  }

  for (let i = 0; i < result.length; i++) {
    const item = items[i], mark = result[i]
    if (!item || !mark) continue
    const cx = item.x + item.w / 2, cy = item.y + item.h / 2
    const fw = mark.width * crop.w, fh = mark.depth * crop.h
    mark.x = (cx - fw / 2 - crop.x) / crop.w
    mark.y = (cy - fh / 2 - crop.y) / crop.h
  }
  return result
}
