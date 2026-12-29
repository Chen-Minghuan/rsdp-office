import type { FurnitureObject } from '~/types/office'

/** 样式粘贴只更新这些外观/规格字段；位置、旋转、归属、商品绑定、组合关系与锁定状态均不改动。 */
export const FURNITURE_STYLE_FIELDS = [
  'furnitureTemplateId',
  'moduleSnapshot',
  'label',
  'w',
  'h',
  'heightMm',
  'wingWidthMm',
  'mirrorX',
  'mirrorY',
] as const

export type FurnitureStyleField = typeof FURNITURE_STYLE_FIELDS[number]

export interface FurnitureStyleSnapshot {
  furnitureTemplateId: string
  moduleSnapshot?: FurnitureObject['moduleSnapshot']
  label?: string
  w: number
  h: number
  heightMm?: number
  wingWidthMm?: number
  mirrorX?: boolean
  mirrorY?: boolean
}

function cloneModuleSnapshot(snapshot: FurnitureObject['moduleSnapshot']): FurnitureObject['moduleSnapshot'] {
  return snapshot ? JSON.parse(JSON.stringify(snapshot)) as FurnitureObject['moduleSnapshot'] : undefined
}

export function captureFurnitureStyle(item: FurnitureObject): FurnitureStyleSnapshot {
  return {
    furnitureTemplateId: item.furnitureTemplateId,
    moduleSnapshot: cloneModuleSnapshot(item.moduleSnapshot),
    label: item.label,
    w: item.w,
    h: item.h,
    heightMm: item.heightMm,
    wingWidthMm: item.wingWidthMm,
    mirrorX: item.mirrorX,
    mirrorY: item.mirrorY,
  }
}

export function applyFurnitureStyle(target: FurnitureObject, style: FurnitureStyleSnapshot): FurnitureObject {
  return {
    ...target,
    furnitureTemplateId: style.furnitureTemplateId,
    moduleSnapshot: cloneModuleSnapshot(style.moduleSnapshot),
    label: style.label,
    w: style.w,
    h: style.h,
    heightMm: style.heightMm,
    wingWidthMm: style.wingWidthMm,
    mirrorX: style.mirrorX,
    mirrorY: style.mirrorY,
  }
}

export function sameFurnitureStyle(target: FurnitureObject, style: FurnitureStyleSnapshot): boolean {
  return target.furnitureTemplateId === style.furnitureTemplateId
    && JSON.stringify(target.moduleSnapshot ?? null) === JSON.stringify(style.moduleSnapshot ?? null)
    && target.label === style.label
    && target.w === style.w
    && target.h === style.h
    && target.heightMm === style.heightMm
    && target.wingWidthMm === style.wingWidthMm
    && !!target.mirrorX === !!style.mirrorX
    && !!target.mirrorY === !!style.mirrorY
}

/** 款式、尺寸、侧翼或镜像变化会影响占地，粘贴前必须按目标位置做硬校验。 */
export function furnitureStyleFootprintChanged(target: FurnitureObject, style: FurnitureStyleSnapshot): boolean {
  return target.furnitureTemplateId !== style.furnitureTemplateId
    || JSON.stringify(target.moduleSnapshot ?? null) !== JSON.stringify(style.moduleSnapshot ?? null)
    || target.w !== style.w
    || target.h !== style.h
    || target.heightMm !== style.heightMm
    || target.wingWidthMm !== style.wingWidthMm
    || !!target.mirrorX !== !!style.mirrorX
    || !!target.mirrorY !== !!style.mirrorY
}
