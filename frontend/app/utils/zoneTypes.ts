import type { ZoneType } from '~/types/office'

export const ZONE_TYPE_LABELS: Record<ZoneType, string> = {
  OPEN_OFFICE: '开放办公区',
  MEETING_ROOM: '会议室',
  EXECUTIVE_OFFICE: '经理办公室',
  RECEPTION: '接待区',
  COLLABORATION: '协作区',
  TRAINING_ROOM: '培训室',
  PHONE_BOOTH: '电话间',
  PANTRY: '茶水间',
  PRINT_AREA: '打印区',
  STORAGE: '储藏室',
  SERVER_ROOM: '机房',
  CORRIDOR: '走廊通道',
  BATHROOM: '卫生洁具',
  OTHER: '其他区域',
}

export const ZONE_TYPES = Object.entries(ZONE_TYPE_LABELS) as [ZoneType, string][]

export function standardZoneType(value: string): ZoneType | undefined {
  return Object.hasOwn(ZONE_TYPE_LABELS, value) ? value as ZoneType : undefined
}
