<script setup lang="ts">
import { homepagePath, productSchemeRoute } from '~/utils/projectBenchRoutes'
const { isDataEntry } = useAuth()
const { links, activeLink, isDesignWorkflow, floorReady } = useWorkspaceNavigation()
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
    <NuxtLink :to="isDataEntry ? '/products/local' : homepagePath" :aria-label="isDataEntry ? '返回商品录入' : '返回 RSDP 首页'" class="flex items-center gap-2 px-2 py-1 md:min-w-45">
      <span class="text-2xl font-black tracking-tight">RSDP</span>
      <span class="text-[10px] leading-tight text-neutral-600">办公空间<br>智能设计平台</span>
    </NuxtLink>
    <nav v-if="isDataEntry" class="flex items-center gap-3 text-sm font-semibold sm:text-base" aria-label="主导航">
      <NuxtLink to="/products/local" class="primary-link px-3 py-2">商品录入</NuxtLink>
      <NuxtLink to="/products" class="primary-link px-3 py-2">产品库</NuxtLink>
    </nav>
    <nav v-else class="grid w-full grid-cols-4 items-center gap-1 text-center md:w-auto md:flex-1" aria-label="主导航">
      <NuxtLink
        v-for="link in links"
        :key="link.id"
        :to="link.to"
        :aria-current="activeLink === link.id ? 'page' : undefined"
        class="primary-link mx-auto px-1 py-2 text-xs font-semibold transition sm:px-3 sm:text-base lg:text-lg"
      >{{ link.label }}</NuxtLink>
    </nav>
    <span v-if="auditProject?.auditView" data-testid="audit-view-badge"
      class="flex items-center gap-2 border border-bronze/40 px-3 py-1 text-[11px] font-semibold text-bronze-dark"
      title="系统管理员巡查视图：可查看全部工作区项目，修改和导出不可用">
      {{ auditProject.workspaceName || '未归属工作区' }} · 只读查看
    </span>
    <div v-if="showDesignContext || showNavExpand" class="flex min-w-0 basis-full flex-wrap items-center gap-x-3 px-2 pt-1 text-xs text-neutral-600">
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
.primary-link { border-radius: 0.65rem !important; }
.primary-link:hover { background: var(--color-accent-tint); color: var(--color-accent-ink); }
.primary-link[aria-current='page'] { background: var(--color-accent); color: white; }
.topbar-nav-expand { align-items: center; gap: 6px; height: 24px; padding: 0 9px; border: 1px solid var(--color-accent-line); border-radius: 7px !important; background: #fff; color: var(--color-accent-ink); font-size: 11px; font-weight: 700; white-space: nowrap; }
.topbar-nav-expand:hover { background: var(--color-accent-tint); }
</style>
