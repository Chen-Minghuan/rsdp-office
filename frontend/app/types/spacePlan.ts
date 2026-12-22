import type { ZoneType } from '~/types/office'

export interface SpacePlanNode {
  id: string
  kind: 'REGION' | 'ROOM'
  name: string
  parentId: string | null
  standardUse: ZoneType | null
  canvasSpaceId: string | null
}

export interface FloorSpacePlan {
  floorId: string
  revision: number
  nodes: SpacePlanNode[]
  canvasSpaces: Array<{ id: string; name: string | null }>
}

export type FloorSpacePlanChange = Omit<FloorSpacePlan, 'canvasSpaces'>
