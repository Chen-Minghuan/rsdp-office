export interface SpaceColorPair {
  fill: string
  stroke: string
}

export const SPACE_CATEGORY_COLORS: Record<string, SpaceColorPair> = {
  // 功能分区固定五类：一类一色，画布/房间信息/空间树/全案清单共用。
  'FUNC:OFFICE': { fill: '#bdd8fa', stroke: '#4d82c4' },
  'FUNC:MEETING': { fill: '#bce9c9', stroke: '#459661' },
  'FUNC:RECEPTION': { fill: '#ffe1a7', stroke: '#b8862d' },
  'FUNC:LOGISTICS': { fill: '#e3d7c6', stroke: '#8f7a5c' },
  'FUNC:OTHER': { fill: '#dcd2f3', stroke: '#7b68ad' },
  OPEN_OFFICE: { fill: '#bdd8fa', stroke: '#4d82c4' },
  MEETING_ROOM: { fill: '#bce9c9', stroke: '#459661' },
  EXECUTIVE_OFFICE: { fill: '#f4c2d4', stroke: '#b85c7e' },
  RECEPTION: { fill: '#ffe1a7', stroke: '#b8862d' },
  OTHER: { fill: '#dcd2f3', stroke: '#7b68ad' },
  LOUNGE: { fill: '#bedfeb', stroke: '#4b8fa8' },
  // SPACE-001 内置展示分类：一类一色，整层一致。
  COLLABORATION: { fill: '#c6e7f2', stroke: '#4a8ba3' },
  PANTRY: { fill: '#f6e3b4', stroke: '#a98a2f' },
  STORAGE: { fill: '#e3d7c6', stroke: '#8f7a5c' },
  BATHROOM: { fill: '#cfe3f7', stroke: '#5b87b0' },
  SERVER_ROOM: { fill: '#d8dbe2', stroke: '#6f7686' },
}

/** 与功能分区共用的 12 色板；分区与自定义分类都从这里取第一个未占用色。 */
export const SPACE_COLOR_PALETTE = [
  '#FACC15', '#22C55E', '#3B82F6', '#EC4899', '#F97316', '#8B5CF6',
  '#14B8A6', '#EF4444', '#6366F1', '#84CC16', '#06B6D4', '#D946EF',
]

function hsvToHex(hue: number, saturation: number, value: number) {
  const sector = Math.floor(hue * 6)
  const fraction = hue * 6 - sector
  const p = value * (1 - saturation)
  const q = value * (1 - fraction * saturation)
  const t = value * (1 - (1 - fraction) * saturation)
  const [red, green, blue] = [
    [value, t, p], [q, value, p], [p, value, t],
    [p, q, value], [t, p, value], [value, p, q],
  ][sector % 6]!
  const channel = (input: number) => Math.round(input * 255).toString(16).padStart(2, '0')
  return `#${channel(red)}${channel(green)}${channel(blue)}`.toUpperCase()
}

/**
 * 功能分区与自定义展示分类共用的分配算法：先用 12 色板中未占用的颜色，用尽后按黄金角递推补色。
 * 颜色在**创建时分配一次并随数据持久化**，因此其它分区/分类增删不会改变既有颜色。
 */
export function nextUniqueSpaceColor(usedColors: Iterable<string>, sequence = 0): string {
  const used = new Set([...usedColors].map(color => color.toUpperCase()))
  const paletteColor = SPACE_COLOR_PALETTE.find(color => !used.has(color))
  if (paletteColor) return paletteColor
  for (let attempt = 0; attempt < 1000; attempt++) {
    const hue = ((sequence * 137.508 + attempt * 47) % 360) / 360
    const saturation = Math.min(0.62 + (attempt % 2) * 0.08, 1)
    const value = Math.min(0.78 + (attempt % 3) * 0.07, 1)
    const color = hsvToHex(hue, saturation, value)
    if (!used.has(color)) return color
  }
  throw new Error('无法分配唯一的颜色')
}

function hexToRgb(hex: string) {
  const normalized = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return null
  return [0, 2, 4].map(index => parseInt(normalized.slice(index, index + 2), 16))
}

/** 自定义分类只持久化一个基色；填充色与描边色由基色派生，避免画布上出现过深的大面积色块。 */
export function colorPairFromBase(base: string): SpaceColorPair {
  const rgb = hexToRgb(base)
  if (!rgb) return DEFAULT_SPACE_COLOR
  const mix = (target: number, ratio: number) => {
    const channel = (value: number) => Math.round(value + (target - value) * ratio).toString(16).padStart(2, '0')
    return `#${rgb.map(value => channel(value)).join('')}`.toUpperCase()
  }
  return { fill: mix(255, 0.72), stroke: mix(0, 0.25) }
}

/** 早期草稿的自定义分类只存编码、未存颜色：保留原哈希配色作为回退，新数据一律走持久化基色。 */
const CUSTOM_SPACE_COLORS: SpaceColorPair[] = [
  { fill: '#e5d9f2', stroke: '#8a6fb0' },
  { fill: '#d7ecd4', stroke: '#5f9463' },
  { fill: '#f7d9c8', stroke: '#b07a52' },
  { fill: '#d3e6df', stroke: '#548c84' },
  { fill: '#f2d3df', stroke: '#b06a86' },
  { fill: '#dfe3f5', stroke: '#6f7bb0' },
]

function legacyCustomCategoryColor(category: string): SpaceColorPair {
  let hash = 0
  for (let index = 0; index < category.length; index++) hash = (hash * 31 + category.charCodeAt(index)) >>> 0
  return CUSTOM_SPACE_COLORS[hash % CUSTOM_SPACE_COLORS.length]!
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

export function spaceCategoryColor(category?: string | null, customBaseColor?: string | null): SpaceColorPair {
  if (category && Object.hasOwn(SPACE_CATEGORY_COLORS, category)) {
    return SPACE_CATEGORY_COLORS[category]!
  }
  if (category?.startsWith('CUSTOM:')) {
    return customBaseColor ? colorPairFromBase(customBaseColor) : legacyCustomCategoryColor(category)
  }
  return DEFAULT_SPACE_COLOR
}

export function spaceCategoryFill(category?: string | null, customBaseColor?: string | null): string {
  return spaceCategoryColor(category, customBaseColor).fill
}
