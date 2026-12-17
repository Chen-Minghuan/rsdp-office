<script setup lang="ts">
import { homepagePath, productSchemeRoute } from '~/utils/projectBenchRoutes'
const { isDataEntry } = useAuth()
const { links, activeLink, isDesignWorkflow, floorReady } = useWorkspaceNavigation()
const visibleLinks = computed(() => isDataEntry.value ? links.value.filter(link => link.id === 'products') : links.value)
const workspace = useWorkspaceStore()
const store = useOfficeStore()
const route = useRoute()
const auditProject = computed(() => {
  const quoteProject = route.path === '/workspace/quotes'
    ? workspace.projects.find(project => project.projectId === workspace.quoteProjectId)
    : undefined
  return quoteProject?.auditView ? quoteProject : workspace.currentProject
})
const showTemplate = ref(false)
const sidebarCollapsed = useState('app-sidebar-collapsed', () => false)
const showDesignContext = computed(() => isDesignWorkflow.value && floorReady.value)
const isProposalPage = computed(() => route.path === '/proposal')
const showNavExpand = computed(() => isProposalPage.value && sidebarCollapsed.value)
watch(showDesignContext, visible => { if (!visible) showTemplate.value = false })

function openTemplateLayout(zoneId: string) {
  showTemplate.value = false
  // 模板副本是新空间，不能沿用旧图纸 analysisId，否则刷新会被旧识别结果覆盖；实验参数可保留。
  return navigateTo(productSchemeRoute(workspace.currentFloorId, zoneId, { renderExperiment: route.query.renderExperiment }))
}
</script>

<template>
  <header class="flex flex-none flex-wrap items-center gap-x-6 border-b border-neutral-300 bg-white px-2 py-2 sm:px-5" data-testid="workspace-topbar">
    <NuxtLink :to="isDataEntry ? '/products' : homepagePath" :aria-label="isDataEntry ? '返回产品库' : '返回 RSDP 首页'" class="order-1 flex items-center gap-2 px-2 py-1 md:min-w-45">
      <span class="text-2xl font-black tracking-tight">RSDP</span>
      <span class="text-[10px] leading-tight text-neutral-600">办公空间<br>智能设计平台</span>
    </NuxtLink>
    <nav :class="isDataEntry ? 'grid order-3 w-full grid-cols-1 items-center gap-1 text-center md:order-2 md:w-auto' : 'grid order-3 w-full grid-cols-5 items-center gap-1 text-center md:order-2 md:w-auto md:flex-1'" aria-label="主导航">
      <NuxtLink
        v-for="link in visibleLinks"
        :key="link.id"
        :to="link.to"
        :aria-current="activeLink === link.id ? 'page' : undefined"
        class="topbar-link"
      >
        <TopbarNavIcon :name="link.id" />
        <span>{{ link.label }}</span>
      </NuxtLink>
    </nav>
    <AppUserSession variant="topbar" class="order-2 ml-auto w-48 sm:w-56 md:order-3 md:w-64" />
    <span v-if="auditProject?.auditView" data-testid="audit-view-badge"
      class="order-4 flex items-center gap-2 border border-bronze/40 px-3 py-1 text-[11px] font-semibold text-bronze-dark"
      title="系统管理员巡查视图：可查看全部工作区项目，修改和导出不可用">
      {{ auditProject.workspaceName || '未归属工作区' }} · 只读查看
    </span>
    <div v-if="showDesignContext || showNavExpand" class="order-5 flex min-w-0 basis-full flex-wrap items-center gap-x-3 px-2 pt-1 text-xs text-neutral-600">
      <button v-if="showNavExpand" type="button" class="topbar-nav-expand hidden md:inline-flex" data-testid="sidebar-expand-handle" aria-label="展开项目导航" title="展开项目导航" @click="sidebarCollapsed = false"><AppIcon name="arrowRight" size="3" /><span>项目导航</span></button>
      <template v-if="showDesignContext">
        <span data-testid="workspace-topbar-context">{{ workspace.currentProjectName }} / {{ workspace.currentFloorName }}</span>
        <span v-if="store.files[0]" class="hidden max-w-[24rem] truncate sm:inline" :title="store.files[0].name">{{ store.files[0].name }}</span>
        <button v-if="store.spaceTemplate" type="button" class="text-accent-ink hover:underline" @click="showTemplate = true">
          查看空间模板<template v-if="!store.spaceTemplateCurrent">（需更新）</template>
        </button>
      </template>
    </div>
    <OfficeCanvasSpaceTemplateDialog
      v-if="showTemplate && showDesignContext"
      @close="showTemplate = false"
      @layout="openTemplateLayout"
    />
  </header>
</template>

<style scoped>
.topbar-link { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 6px 2px 7px; border-radius: 0.65rem; color: #262626; font-size: 12px; font-weight: 600; line-height: 1.2; white-space: nowrap; transition: background .16s, color .16s; }
.topbar-link :deep(.topbar-nav-icon) { color: #4c7ce0; }
.topbar-link:hover { background: var(--color-accent-tint); color: var(--color-accent-ink); }
.topbar-link:hover :deep(.topbar-nav-icon) { color: var(--color-accent-ink); }
.topbar-link[aria-current='page'] { background: var(--color-accent); color: white; }
.topbar-link[aria-current='page'] :deep(.topbar-nav-icon) { color: white; }
@media (min-width: 640px) {
  .topbar-link { gap: 3px; padding: 6px 8px 7px; font-size: 15px; }
}
@media (min-width: 1024px) {
  .topbar-link { padding: 6px 12px 7px; font-size: 16px; }
}
.topbar-nav-expand { align-items: center; gap: 6px; height: 24px; padding: 0 9px; border: 1px solid var(--color-accent-line); border-radius: 7px !important; background: #fff; color: var(--color-accent-ink); font-size: 11px; font-weight: 700; white-space: nowrap; }
.topbar-nav-expand:hover { background: var(--color-accent-tint); }
</style>
