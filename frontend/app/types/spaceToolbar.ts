/** 空间核对页与房间排版页共用工具栏（SpaceToolbar）的单个按钮状态。未提供的工具默认不显示。 */
export interface SpaceToolbarToolState {
  active?: boolean
  disabled?: boolean
  /** 悬停/聚焦时显示的说明；为空则不显示。 */
  hint?: string
  testId?: string
  expanded?: boolean
  hidden?: boolean
  activate?: () => void
}

export interface SpaceToolbarPointerTool {
  key: string
  icon: string
  label: string
  active?: boolean
  pressed?: boolean
  testId?: string
  hint?: string
  activate: () => void
}

export interface SpaceToolbarPrimary {
  label: string
  icon: 'enterRoom' | 'exitRoom'
  disabled?: boolean
  ariaDisabled?: boolean
  title?: string
  testId?: string
}
