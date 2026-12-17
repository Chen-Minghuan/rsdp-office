import type { RoomSchemeSlots, RoomSchemeState, SchemeSlot, SchemeSlotFurniture } from '~/types/productScheme'

/** 房间方案最多支持三种：Plan A / Plan B / Plan C。 */
export const SCHEME_SLOT_ORDER: readonly SchemeSlot[] = ['A', 'B', 'C']

export function isSchemeSlot(value: unknown): value is SchemeSlot {
  return value === 'A' || value === 'B' || value === 'C'
}

/**
 * 已创建的方案槽列表（按 A/B/C 排序，始终包含当前激活槽）。
 * 兼容旧版接口：未返回 slots 字段时按 alternativeSaved 推断 Plan A/B。
 */
export function schemeStateSlots(state: Pick<RoomSchemeState, 'activeSlot' | 'alternativeSaved' | 'slots'> | null | undefined): SchemeSlot[] {
  const active = state && isSchemeSlot(state.activeSlot) ? state.activeSlot : 'A'
  if (state && Array.isArray(state.slots)) {
    const listed = state.slots.filter(isSchemeSlot)
    const slots = SCHEME_SLOT_ORDER.filter(slot => slot === active || listed.includes(slot))
    return slots.length ? slots : [active]
  }
  const alternativeSaved = !!state?.alternativeSaved
  if (alternativeSaved || active !== 'A') return ['A', 'B']
  return ['A']
}

/** 下一个可创建的方案槽；已创建 A/B/C 三种后返回 null。 */
export function nextSchemeSlot(created: readonly SchemeSlot[]): SchemeSlot | null {
  return SCHEME_SLOT_ORDER.find(slot => !created.includes(slot)) ?? null
}

/** 读取某个方案槽的家具摘要；兼容旧接口仅返回 active/inactive 的情况。 */
export function schemeSlotFurniture(slots: RoomSchemeSlots | null | undefined, slot: SchemeSlot): SchemeSlotFurniture[] | null {
  if (!slots) return null
  if (slots.bySlot) {
    return Array.isArray(slots.bySlot[slot]) ? slots.bySlot[slot]! : null
  }
  if (slots.activeSlot === slot) return slots.active
  if (slot === 'A' || slot === 'B') return slots.inactive
  return null
}
