<script setup lang="ts">
import { homepagePath } from '~/utils/projectBenchRoutes'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
const { isDataEntry, user } = useAuth()
const { links, activeLink, isProjectOverview } = useWorkspaceNavigation()
const {
  promptOpen: spaceEditPromptOpen,
  openPrompt: openSpaceEditPrompt,
  closePrompt: closeSpaceEditPrompt,
  confirmPrompt: confirmSpaceEditPrompt,
  reset: resetSpaceEditGuard,
} = useSpaceEditGuard()
const visibleLinks = computed(() => isDataEntry.value ? links.value.filter(link => link.id === 'products') : links.value)
const workspace = useWorkspaceStore()
const route = useRoute()
const { notify } = useNotify()
const shouldGuardSpaceEdit = computed(() => {
  if (!isProjectOverview.value || !workspace.currentFloorId || !workspace.projects.length) return false
  const project = workspace.currentProject
  if (!project || project.auditView) return false
  return !authEnabled || user.value?.role === 'DEALER' || projectPermissionsFor(project, user.value?.userId).includes('EDIT')
})
function onNavClick(event: MouseEvent) {
  if (!shouldGuardSpaceEdit.value) return
  const target = event.target as Element | null
  if (!target?.closest?.('[data-nav-id="space"]')) return
  event.preventDefault()
  event.stopPropagation()
  openSpaceEditPrompt()
}
watch([isProjectOverview, shouldGuardSpaceEdit, () => workspace.currentFloorId, () => workspace.currentProject?.projectId], ([overview, guard]) => {
  if (!overview || !guard) resetSpaceEditGuard()
})
const auditProject = computed(() => {
  const quoteProject = route.path === '/workspace/quotes'
    ? workspace.projects.find(project => project.projectId === workspace.quoteProjectId)
    : undefined
  return quoteProject?.auditView ? quoteProject : workspace.currentProject
})
</script>

<template>
  <header class="flex flex-none flex-wrap items-center gap-x-6 border-b border-neutral-300 bg-white px-2 py-2 sm:px-5" data-testid="workspace-topbar">
    <NuxtLink :to="isDataEntry ? '/products' : homepagePath" :aria-label="isDataEntry ? '返回产品库' : '返回 RSDP 首页'" class="order-1 flex items-center gap-2 px-2 py-1 md:min-w-45">
      <span class="text-2xl font-black tracking-tight">RSDP</span>
      <span class="text-[10px] leading-tight text-neutral-600">办公空间<br>智能设计平台</span>
    </NuxtLink>
    <nav :class="isDataEntry ? 'grid order-3 w-full grid-cols-1 items-center gap-1 text-center md:order-2 md:w-auto' : 'grid order-3 w-full grid-cols-6 items-center gap-1 text-center md:order-2 md:w-auto md:flex-1'" aria-label="主导航" @click.capture="onNavClick">
      <template v-for="link in visibleLinks" :key="link.id">
        <button
          v-if="link.pending || !link.to"
          type="button"
          class="topbar-link"
          :title="`${link.label}功能待开发`"
          @click="notify({ message: `${link.label}功能即将上线，敬请期待`, type: 'info', scopeId: 'product-canvas' })"
        >
          <TopbarNavIcon :name="link.id" />
          <span>{{ link.label }}</span>
        </button>
        <NuxtLink
          v-else
          :to="link.to"
          :aria-current="activeLink === link.id ? 'page' : undefined"
          :data-nav-id="link.id"
          class="topbar-link"
        >
          <TopbarNavIcon :name="link.id" />
          <span>{{ link.label }}</span>
        </NuxtLink>
      </template>
    </nav>
    <AppUserSession variant="topbar" class="order-2 ml-auto w-36 sm:w-40 md:order-3 md:w-44" />
    <span v-if="auditProject?.auditView" data-testid="audit-view-badge"
      class="order-4 flex items-center gap-2 border border-bronze/40 px-3 py-1 text-[11px] font-semibold text-bronze-dark"
      title="系统管理员巡查视图：可查看全部工作区项目，修改和导出不可用">
      {{ auditProject.workspaceName || '未归属工作区' }} · 只读查看
    </span>
    <SpaceEditGuardDialog v-if="spaceEditPromptOpen" @close="closeSpaceEditPrompt" @confirm="confirmSpaceEditPrompt" />
  </header>
</template>

<style scoped>
.topbar-link { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 6px 2px 7px; border-radius: 0.65rem; color: #262626; font-size: 12px; font-weight: 600; line-height: 1.2; white-space: nowrap; transition: background .16s, color .16s; }
.topbar-link :deep(.topbar-nav-icon) { color: #4c7ce0; }
.topbar-link:hover { background: var(--color-accent-tint); color: var(--color-accent-ink); }
.topbar-link:hover :deep(.topbar-nav-icon) { color: var(--color-accent-ink); }
.topbar-link[aria-current='page'] { background: var(--color-accent-tint); color: var(--color-accent-ink); }
.topbar-link[aria-current='page']::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--color-accent); pointer-events: none; }
.topbar-link[aria-current='page'] :deep(.topbar-nav-icon) { color: var(--color-accent-ink); }
@media (min-width: 640px) {
  .topbar-link { gap: 3px; padding: 6px 8px 7px; font-size: 15px; }
}
@media (min-width: 1024px) {
  .topbar-link { padding: 6px 12px 7px; font-size: 16px; }
}
.topbar-nav-expand { align-items: center; gap: 6px; height: 24px; padding: 0 9px; border: 1px solid var(--color-accent-line); border-radius: 7px !important; background: #fff; color: var(--color-accent-ink); font-size: 11px; font-weight: 700; white-space: nowrap; }
.topbar-nav-expand:hover { background: var(--color-accent-tint); }
</style>
