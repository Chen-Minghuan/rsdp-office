export interface FavoriteFolder {
  folderId: string
  name: string
  itemCount: number
  defaultFolder: boolean
  selected: boolean
}

export interface ProjectFavoriteState {
  selected: boolean
}

export type FavoriteTagItemType = 'PRODUCT' | 'BUNDLE'

export interface FavoriteItemTags {
  itemType: FavoriteTagItemType
  itemId: string
  tags: string[]
}
