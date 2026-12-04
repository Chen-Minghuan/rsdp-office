import defaults from './officeHomepageDefaults.json'

export const homepageDefaults = defaults
export type HomepageCopy = typeof defaults.copy
export type DefaultHomepageCaseId = keyof typeof defaults.cases
export type HomepageCaseId = string
export type HomepageImageId = string

export interface HomepageCase {
  title: string
  space: string
  style: string
  alt: string
  note: string
  material: string
  furniture: string
  palette: { name: string; color: string }[]
}

export interface HomepageEntry<T> {
  revision: string
  value: T
}

export interface HomepageSnapshot {
  copy: HomepageEntry<HomepageCopy> | null
  cases: Partial<Record<HomepageCaseId, HomepageEntry<HomepageCase>>>
  images: Partial<Record<HomepageImageId, string>>
  removedCases: HomepageCaseId[]
}

export interface HomepageCaseUpdate {
  id: HomepageCaseId
  entry: HomepageEntry<HomepageCase>
  imageRevision: string | null
}

export const homepageCaseIds = Object.keys(defaults.cases) as DefaultHomepageCaseId[]
export const emptyHomepageSnapshot = (): HomepageSnapshot => ({ copy: null, cases: {}, images: {}, removedCases: [] })

export function isDefaultHomepageCase(id: string): id is DefaultHomepageCaseId {
  return Object.hasOwn(defaults.cases, id)
}

export function homepageCases(snapshot: HomepageSnapshot): (HomepageCase & { id: HomepageCaseId })[] {
  const removed = new Set(snapshot.removedCases ?? [])
  const ids = new Set([...homepageCaseIds, ...Object.keys(snapshot.cases)])
  return [...ids].filter(id => !removed.has(id)).flatMap(id => {
    const content = snapshot.cases[id]?.value ?? (isDefaultHomepageCase(id) ? defaults.cases[id] : undefined)
    return content ? [{ id, ...content }] : []
  })
}
