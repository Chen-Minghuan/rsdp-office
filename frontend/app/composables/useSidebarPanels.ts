export type SidebarPanelKey = 'structure' | 'references' | 'requirements'

export function useSidebarPanels() {
  const collapsedPanels = useState<Record<SidebarPanelKey, boolean>>('office-sidebar-collapsed-panels', () => ({
    structure: false,
    references: false,
    requirements: false,
  }))

  function isCollapsed(key: SidebarPanelKey) {
    return collapsedPanels.value[key] === true
  }

  function togglePanel(key: SidebarPanelKey) {
    collapsedPanels.value = { ...collapsedPanels.value, [key]: !isCollapsed(key) }
  }

  return { collapsedPanels, isCollapsed, togglePanel }
}
