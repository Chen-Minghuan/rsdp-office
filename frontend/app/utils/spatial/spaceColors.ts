export interface SpaceColorPair {
  fill: string
  stroke: string
}

export const SPACE_CATEGORY_COLORS: Record<string, SpaceColorPair> = {
  OPEN_OFFICE: { fill: '#bdd8fa', stroke: '#4d82c4' },
  MEETING_ROOM: { fill: '#bce9c9', stroke: '#459661' },
  EXECUTIVE_OFFICE: { fill: '#f4c2d4', stroke: '#b85c7e' },
  RECEPTION: { fill: '#ffe1a7', stroke: '#b8862d' },
  OTHER: { fill: '#dcd2f3', stroke: '#7b68ad' },
  LOUNGE: { fill: '#bedfeb', stroke: '#4b8fa8' },
}

export const DEFAULT_SPACE_COLOR: SpaceColorPair = {
  fill: '#cce4e0',
  stroke: '#548c84',
}

export const SPACE_ERROR_COLOR = {
  fill: '#f87171',
  stroke: '#dc2626',
  selectedStroke: '#b91c1c',
  labelBg: '#fef2f2',
  labelText: '#b91c1c',
} as const

export function spaceCategoryColor(category?: string | null): SpaceColorPair {
  if (category && Object.hasOwn(SPACE_CATEGORY_COLORS, category)) {
    return SPACE_CATEGORY_COLORS[category]!
  }
  return DEFAULT_SPACE_COLOR
}

export function spaceCategoryFill(category?: string | null): string {
  return spaceCategoryColor(category).fill
}
