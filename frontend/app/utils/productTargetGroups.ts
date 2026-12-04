export interface SchemeTargetLike {
  moduleId: string
  moduleLabel: string
  widthMm: number | null
  depthMm: number | null
  targetCategory: string | null
  waiting: boolean
}

export interface SchemeTargetGroup<T extends SchemeTargetLike> {
  key: string
  label: string
  targets: T[]
}

export function groupSchemeTargets<T extends SchemeTargetLike>(targets: T[]): SchemeTargetGroup<T>[] {
  const groups = new Map<string, SchemeTargetGroup<T>>()
  for (const target of targets) {
    if (!target.targetCategory || target.widthMm == null || target.depthMm == null) {
      const key = `single:${target.moduleId}`
      groups.set(key, { key, label: target.moduleLabel, targets: [target] })
      continue
    }
    const key = [target.targetCategory, Math.round(target.widthMm), Math.round(target.depthMm), target.waiting ? 'waiting' : 'bound'].join('|')
    const existing = groups.get(key)
    if (existing) existing.targets.push(target)
    else groups.set(key, { key, label: target.moduleLabel, targets: [target] })
  }
  return [...groups.values()]
}
