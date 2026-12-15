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

export function parseRequirementPoints(text: string): string[] {
  return text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => line.replace(/^\d+\s*[、.．)]\s*/, '').trim())
    .filter(Boolean)
}

export function formatRequirementPoints(points: string[]): string {
  return points.map((point, index) => `${index + 1}、${point}`).join('\n')
}
