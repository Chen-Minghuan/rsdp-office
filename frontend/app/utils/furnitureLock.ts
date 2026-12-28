import type { FurnitureObject } from '~/types/office'

/** 单件家具锁定守卫：与房间锁定相同的提示口径，防误编辑而非权限控制。 */
export function furnitureLockedProblem(items: Array<Pick<FurnitureObject, 'locked'>>, action = '修改'): string | null {
  return items.some(item => item.locked) ? `已锁定，请先解锁后再${action}` : null
}
