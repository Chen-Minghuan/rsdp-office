export interface RequirementHighlightPart {
  text: string
  match: boolean
}

export function splitRequirementHighlights(text: string, keyword: string): RequirementHighlightPart[] {
  const target = keyword.trim()
  if (!target) return [{ text, match: false }]
  const lowerText = text.toLowerCase()
  const lowerTarget = target.toLowerCase()
  const parts: RequirementHighlightPart[] = []
  let cursor = 0
  while (cursor < text.length) {
    const hit = lowerText.indexOf(lowerTarget, cursor)
    if (hit < 0) {
      parts.push({ text: text.slice(cursor), match: false })
      break
    }
    if (hit > cursor) parts.push({ text: text.slice(cursor, hit), match: false })
    parts.push({ text: text.slice(hit, hit + target.length), match: true })
    cursor = hit + target.length
  }
  return parts.length ? parts : [{ text, match: false }]
}

export function matchingRequirementIndexes(points: string[], keyword: string): number[] {
  const target = keyword.trim().toLowerCase()
  if (!target) return []
  return points.map((text, index) => text.toLowerCase().includes(target) ? index : -1).filter(index => index >= 0)
}

export function cycleMatchIndex(current: number, count: number, delta: number): number {
  if (count <= 0) return 0
  return ((current % count) + count + delta) % count
}

export interface RequirementPointLine {
  lineIndex: number
  prefix: string
  text: string
}

const LIST_PREFIX = /^(\d+\s*(?:[、)）]|[.．](?!\d))\s*)(.*)$/

function splitRequirementLine(line: string) {
  const trimmed = line.trim()
  if (!trimmed) return null
  const match = trimmed.match(LIST_PREFIX)
  const prefix = match ? match[1] : ''
  const text = (match ? match[2] : trimmed).trim()
  return text ? { prefix, text } : null
}

/** 按原始行定位需求条目：区分列表编号与小数点，保留空行和原行顺序。 */
export function parseRequirementLines(text: string): RequirementPointLine[] {
  const result: RequirementPointLine[] = []
  text.split(/\r?\n/).forEach((line, lineIndex) => {
    const entry = splitRequirementLine(line)
    if (entry) result.push({ lineIndex, ...entry })
  })
  return result
}

export function parseRequirementPoints(text: string): string[] {
  return parseRequirementLines(text).map(line => line.text)
}

/** 只替换被编辑的原始行，保留行号前缀、其余行文本、空行与换行风格。 */
export function replaceRequirementPoint(text: string, index: number, nextText: string): string | null {
  const entry = parseRequirementLines(text)[index]
  if (!entry) return null
  const lineEnding = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const original = lines[entry.lineIndex] ?? ''
  const indent = original.match(/^\s*/)?.[0] ?? ''
  lines[entry.lineIndex] = `${indent}${entry.prefix}${nextText}`
  return lines.join(lineEnding)
}

export function formatRequirementPoints(points: string[]): string {
  return points.map((point, index) => `${index + 1}. ${point}`).join('\n')
}
