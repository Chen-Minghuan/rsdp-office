/**
 * 商品颜色筛选色块解析器。
 * 主库颜色只有文本（本地颜色 ∪ 公共 colorPrimaryName），没有 hex 字段，以下色值均为前端近似色，
 * 仅用于筛选 chip 上的颜色辨识，不代表商品实物精确色号。
 * 复合颜色文本由后端 CatalogColorWords 拆成单色选项并过滤配置词，这里只处理单个颜色词。
 */
export const CATALOG_COLOR_HEX_DICTIONARY: Readonly<Record<string, string>> = {
  // 原型 15 色
  复古黑: '#2B2B2E',
  橄榄绿: '#59635A',
  深金胡桃木: '#6B4A2E',
  米白色: '#EAE3D8',
  原木色: '#C8A87E',
  浅灰色: '#C9CDD4',
  藏蓝: '#2E4975',
  砖红: '#963A32',
  焦糖棕: '#8F612B',
  墨绿: '#313F29',
  卡其: '#B9B580',
  米黄: '#D9C9A3',
  胡桃木: '#8C6A31',
  浅橡木: '#D3B98F',
  白色: '#FFFFFF',
  // 真实商品常见色名（近似色）
  暮山黑橡: '#3B312B',
  侘寂浅色: '#DDD5C7',
  白橡灰: '#C4BFB6',
  美拉德色: '#8C5A3C',
  中古色: '#7A5C40',
  番茄红: '#D94436',
  薄荷绿: '#9ED8C0',
  米白: '#F2EDE4',
  米灰: '#CFC9BE',
  墨灰木色: '#4E4944',
  墨绿灰: '#4B574D',
  灰绿: '#8A9A86',
  酒红: '#7B2532',
  黑色: '#1E1E20',
  灰色: '#9CA0A6',
  棕色: '#7D5438',
}

/** 词根近似色；排在前面的长词优先匹配，避免「胡桃/卡其/橡木」被单字词根截胡。 */
const COLOR_ROOTS: ReadonlyArray<readonly [string, string]> = [
  ['卡其', '#B9B580'],
  ['胡桃', '#8C6A31'],
  ['橡木', '#D3B98F'],
  ['黑', '#2B2B2E'],
  ['白', '#FFFFFF'],
  ['灰', '#9CA0A6'],
  ['绿', '#4F7D5C'],
  ['红', '#C84038'],
  ['蓝', '#3A6EA5'],
  ['黄', '#DCC263'],
  ['棕', '#7D5438'],
  ['紫', '#7E5BA6'],
  ['米', '#EAE3D8'],
  ['橙', '#DF8A3D'],
  ['粉', '#E2A9B8'],
  ['青', '#57A3A3'],
]

/** 硬件/功能配置词本身不是颜色，含这些词的词整体不画色块（与后端 CatalogColorWords 同步）。 */
const NON_COLOR_PATTERNS = /灯带|带灯|电力轨道|轨道|独立副柜|副柜|独立升降台|升降台|双电机|电机|烧水壶|乌金石|茶盘|铝框|钢脚|生态皮|图样|手绘|不统一/
const NON_COLOR_TOKENS = new Set(['混纺', '实色漆'])
/** 颜色词尾带的工艺后缀（如「黄棕色实色漆」「酒红混纺」），剥掉后再按颜色词解析。 */
const CRAFT_SUFFIXES = ['实色漆', '混纺']

const resolveCache = new Map<string, string | undefined>()

/** 单个颜色词 → 色值。复合颜色文本由后端拆成单色选项，前端不再拆词；认不出的一律不画色块。 */
export function catalogColorSwatch(name: string): string | undefined {
  const key = name ?? ''
  if (resolveCache.has(key)) return resolveCache.get(key)
  const hex = resolveToken(key)
  resolveCache.set(key, hex)
  return hex
}

function resolveToken(token: string): string | undefined {
  let word = token.trim()
  if (!word || NON_COLOR_PATTERNS.test(word) || NON_COLOR_TOKENS.has(word)) return undefined
  let changed = true
  while (changed && word) {
    changed = false
    for (const suffix of CRAFT_SUFFIXES) {
      if (word.endsWith(suffix) && word.length > suffix.length) {
        word = word.slice(0, -suffix.length)
        changed = true
      }
    }
  }
  if (!word || NON_COLOR_TOKENS.has(word)) return undefined
  // 「黑」与「黑色」等同义写法共用同一色值，避免同名不同色。
  const exact = CATALOG_COLOR_HEX_DICTIONARY[word]
    ?? (word.endsWith('色') ? undefined : CATALOG_COLOR_HEX_DICTIONARY[`${word}色`])
  if (exact) return exact

  // 词根兜底只看词尾主色根（「××绿」「××棕」由后缀决定主色），不做“包含任意色根”的宽泛匹配，
  // 否则多字色名容易被涂上无关颜色（例如名称里带「胡桃」就被涂成棕色）。
  const stem = word.endsWith('色') && word.length > 1 ? word.slice(0, -1) : word
  for (const [root, hex] of COLOR_ROOTS) {
    if (stem.endsWith(root)) return hex
  }
  return undefined
}

/** 白色/浅色块在白底上需要更深一点的细边框以便辨认。 */
export function isLightCatalogSwatch(hex: string): boolean {
  const value = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return false
  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.8
}
