<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { canViewDealerTeams } from '~/composables/useDealerTeams'
import { UserGroupIcon } from '@heroicons/vue/24/outline'
import { isWorkspaceEmployee } from '~/utils/workspaceType'
import { projectPermissionsFor } from '~/utils/projectPermissions'

const props = withDefaults(defineProps<{ variant?: 'sidebar' | 'topbar' }>(), { variant: 'sidebar' })
const auth = useAuth()
const { user } = auth
const workspace = useWorkspaceStore()
const api = useOfficeApi()
const route = useRoute()
const panelId = useId()

const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const open = ref(false)
const pricingOpen = ref(false)
const panelStyle = ref<Record<string, string>>({})
const hasRecentQuote = ref(false)
const accountBadge = ref<number | null>(null)
const badgesLoading = ref(false)
const badgesLoaded = ref(false)
let closeTimer: ReturnType<typeof setTimeout> | null = null
let badgeGeneration = 0
let sidebarObserver: ResizeObserver | null = null

const showDealerEntries = computed(() => !authEnabled || user.value?.role === 'DEALER')
const showQuoteEntry = computed(() => !auth.isDataEntry.value && (showDealerEntries.value || workspace.projects.some(project =>
  projectPermissionsFor(project, user.value?.userId).includes('QUOTE_READ'))))
const displayName = computed(() => user.value?.displayName || user.value?.username || (authEnabled ? '' : '本地开发'))
const avatarChar = computed(() => (displayName.value.trim()[0] || '').toUpperCase())
const quoteProject = computed(() => workspace.currentProject || workspace.projects[0] || null)
const pricingProject = computed(() => {
  const actor = user.value
  const project = workspace.currentProject
  if (!authEnabled || !project || workspace.switching || actor?.role !== 'USER'
    || actor.workspaceType !== 'DEALER' || actor.factorySales) return null
  const leader = project.leader
  return leader && leader.userId === actor.userId && !leader.factorySales
    && leader.permissions?.includes('READ') ? project : null
})

function clearCloseTimer() {
  if (closeTimer) clearTimeout(closeTimer)
  closeTimer = null
}

function updatePanelPosition() {
  const triggerElement = trigger.value
  if (!triggerElement) return
  const aside = root.value?.closest('aside')?.getBoundingClientRect()
  const triggerRect = triggerElement.getBoundingClientRect()
  const isTopbar = props.variant === 'topbar'
  const width = Math.min(isTopbar ? triggerRect.width : 192, window.innerWidth - 24)
  const preferredLeft = isTopbar ? triggerRect.right - width : (aside?.left ?? triggerRect.left) + 16
  const left = Math.max(12, Math.min(preferredLeft, window.innerWidth - width - 12))
  panelStyle.value = {
    width: `${width}px`,
    left: `${left}px`,
    ...(isTopbar
      ? { top: `${triggerRect.bottom + 8}px` }
      : { bottom: `${window.innerHeight - triggerRect.top + 8}px` }),
  }
}

function openPanel() {
  clearCloseTimer()
  if (open.value) return
  updatePanelPosition()
  open.value = true
  void loadMenuBadges()
}

function closePanel(restoreFocus = false) {
  clearCloseTimer()
  if (!open.value) return
  open.value = false
  if (restoreFocus) nextTick(() => trigger.value?.focus())
}

function scheduleClose() {
  clearCloseTimer()
  closeTimer = setTimeout(() => {
    closeTimer = null
    closePanel()
  }, 160)
}

function togglePanel() {
  if (open.value) closePanel()
  else openPanel()
}

function openProjectPricing() {
  if (!pricingProject.value) return
  closePanel()
  pricingOpen.value = true
}

function closeProjectPricing() {
  pricingOpen.value = false
  nextTick(() => trigger.value?.focus())
}

function handlePointerEnter(event: PointerEvent) {
  if (event.pointerType === 'mouse') openPanel()
}

function handlePointerLeave(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || !open.value) return
  const next = event.relatedTarget as Node | null
  if (next && root.value?.contains(next)) return
  scheduleClose()
}

function handleFocusOut(event: FocusEvent) {
  if (!open.value) return
  const next = event.relatedTarget as Node | null
  if (next && root.value?.contains(next)) return
  scheduleClose()
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (open.value && !root.value?.contains(event.target as Node)) closePanel()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return
  event.preventDefault()
  closePanel(true)
}

async function loadMenuBadges(force = false) {
  if (!showQuoteEntry.value && !showDealerEntries.value) return
  if (badgesLoading.value || (badgesLoaded.value && !force)) return
  const generation = ++badgeGeneration
  badgesLoading.value = true
  const projectId = quoteProject.value?.projectId || ''
  const [quoteResult, membersResult] = await Promise.allSettled([
    projectId ? api.latestProjectQuotation(projectId) : Promise.resolve(null),
    showDealerEntries.value ? api.listWorkspaceUsers() : Promise.resolve([]),
  ])
  if (generation !== badgeGeneration) return

  hasRecentQuote.value = quoteResult.status === 'fulfilled' && Boolean(quoteResult.value)
  accountBadge.value = membersResult.status === 'fulfilled'
    ? membersResult.value.filter(member => member.status === 'active' && isWorkspaceEmployee(member, user.value?.userId)).length
    : null
  badgesLoaded.value = true
  badgesLoading.value = false
}

async function logout() {
  await auth.logout()
  useWorkspaceStore().$reset()
  useOfficeStore().$reset()
  // 认证边界使用完整跳转，确保旧页面组件和异步任务不会留在新登录页。
  window.location.assign(useRouter().resolve('/login').href)
}

watch(open, opened => {
  if (opened) {
    nextTick(updatePanelPosition)
    window.addEventListener('resize', updatePanelPosition)
    window.addEventListener('scroll', updatePanelPosition, true)
    document.addEventListener('pointerdown', handleDocumentPointerDown)
    document.addEventListener('keydown', handleDocumentKeydown)
    const aside = root.value?.closest('aside')
    if (aside && typeof ResizeObserver !== 'undefined') {
      sidebarObserver = new ResizeObserver(updatePanelPosition)
      sidebarObserver.observe(aside)
    }
  } else {
    window.removeEventListener('resize', updatePanelPosition)
    window.removeEventListener('scroll', updatePanelPosition, true)
    document.removeEventListener('pointerdown', handleDocumentPointerDown)
    document.removeEventListener('keydown', handleDocumentKeydown)
    sidebarObserver?.disconnect()
    sidebarObserver = null
  }
})

const employeeVersion = useState('workspace-employees-version', () => 0)
watch([() => quoteProject.value?.projectId, employeeVersion], () => {
  badgeGeneration++
  badgesLoading.value = false
  badgesLoaded.value = false
  hasRecentQuote.value = false
  accountBadge.value = null
  if (open.value) void loadMenuBadges(true)
})

watch([auth.storageScope, () => pricingProject.value?.projectId], () => { pricingOpen.value = false }, { flush: 'sync' })

watch(() => route.fullPath, () => {
  closePanel()
  pricingOpen.value = false
  badgeGeneration++
  badgesLoading.value = false
  badgesLoaded.value = false
  hasRecentQuote.value = false
  accountBadge.value = null
})

onBeforeUnmount(() => {
  clearCloseTimer()
  badgeGeneration++
  window.removeEventListener('resize', updatePanelPosition)
  window.removeEventListener('scroll', updatePanelPosition, true)
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeydown)
  sidebarObserver?.disconnect()
})
</script>

<template>
  <div
    ref="root"
    class="relative flex items-center gap-2 text-sm text-muted"
    :class="variant === 'topbar' ? 'flex-none py-1' : 'border-t border-line px-1 py-3'"
    data-testid="user-session"
    @pointerenter="handlePointerEnter"
    @pointerleave="handlePointerLeave"
    @focusout="handleFocusOut"
  >
    <button
      ref="trigger"
      type="button"
      class="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded-lg px-1.5 py-1 text-left transition hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
      :class="{ 'bg-cream': open }"
      :aria-expanded="open"
      :aria-controls="panelId"
      data-testid="workspace-center-trigger"
      @click="togglePanel"
    >
      <span class="min-w-0 flex-1">
        <span class="block truncate text-xs">{{ displayName }}</span>
        <span v-if="user?.factorySales" class="mt-0.5 block text-[10px] text-muted" data-testid="user-session-role">厂家业务员</span>
      </span>
      <span v-if="avatarChar" class="session-avatar grid h-8 w-8 flex-none place-items-center rounded-full bg-accent-tint text-xs font-semibold text-accent-ink" aria-hidden="true">{{ avatarChar }}</span>
    </button>

    <Transition name="workspace-center-panel">
      <div
        v-if="open"
        :id="panelId"
        class="fixed z-[80] max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border border-line bg-white text-ink shadow-panel"
        :style="panelStyle"
        role="region"
        aria-label="工作区中心"
        data-testid="workspace-center-panel"
        @mouseenter="clearCloseTimer"
        @pointerleave="handlePointerLeave"
      >
        <aside class="bg-bg p-2.5">
          <NuxtLink
            to="/favorites"
            class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition"
            :class="route.path === '/favorites' ? 'bg-accent-tint font-semibold text-bronze-dark' : 'text-muted hover:bg-accent-tint'"
            @click="closePanel()"
          >
            <AppIcon name="heartSolid" size="4" />
            <span>收藏</span>
          </NuxtLink>
          <NuxtLink
            v-if="showQuoteEntry"
            to="/workspace/quotes"
            class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition"
            :class="route.path === '/workspace/quotes' ? 'bg-accent-tint font-semibold text-bronze-dark' : 'text-muted hover:bg-accent-tint'"
            @click="closePanel()"
          >
            <AppIcon name="documentText" size="4" />
            <span>商品报价</span>
            <span v-if="hasRecentQuote" class="ml-auto rounded-full bg-white/70 px-1.5 py-0.5 text-[9px] font-medium text-bronze-dark">最近</span>
          </NuxtLink>
          <NuxtLink
            v-if="canViewDealerTeams(user)"
            to="/workspace/teams"
            class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition"
            :class="route.path === '/workspace/teams' ? 'bg-accent-tint font-semibold text-bronze-dark' : 'text-muted hover:bg-accent-tint'"
            @click="closePanel()"
          >
            <UserGroupIcon class="size-4" aria-hidden="true" />
            <span>{{ user?.role === 'DEALER' ? '小组管理' : '我的小组' }}</span>
          </NuxtLink>
          <button v-if="pricingProject" type="button" aria-haspopup="dialog"
            class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-muted transition hover:bg-accent-tint"
            @click="openProjectPricing">
            <AppIcon name="settings" size="4" />
            <span>项目系数</span>
          </button>
          <NuxtLink
            to="/workspace/personal-center"
            class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition"
            :class="route.path === '/workspace/personal-center' ? 'bg-accent-tint font-semibold text-bronze-dark' : 'text-muted hover:bg-accent-tint'"
            @click="closePanel()"
          >
            <AppIcon name="userCircle" size="4" />
            <span>个人中心</span>
          </NuxtLink>
          <NuxtLink
            v-if="showDealerEntries"
            to="/workspace/users"
            class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition"
            :class="route.path === '/workspace/users' ? 'bg-accent-tint font-semibold text-bronze-dark' : 'text-muted hover:bg-accent-tint'"
            @click="closePanel()"
          >
            <AppIcon name="user" size="4" />
            <span>工作区账号</span>
            <span v-if="accountBadge !== null" title="在用员工数" class="ml-auto rounded-full bg-white/70 px-1.5 py-0.5 text-[9px] font-medium text-bronze-dark">{{ accountBadge }}</span>
          </NuxtLink>
          <template v-if="authEnabled">
            <div class="my-1.5 h-px bg-line" aria-hidden="true"></div>
            <button
              type="button"
              class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-muted transition hover:bg-accent-tint"
              @click="logout"
            >
              <AppIcon name="door" size="4" />
              <span>退出登录</span>
            </button>
          </template>
        </aside>
      </div>
    </Transition>
    <ProjectPricingDialog v-if="pricingOpen && pricingProject" :key="`${auth.storageScope.value}:${pricingProject.projectId}`"
      :project-id="pricingProject.projectId" :project-name="pricingProject.projectName" @close="closeProjectPricing" />
  </div>
</template>

<style scoped>
/* main.css 全局强制 * { border-radius:0 !important }，头像需要单独恢复圆形 */
.session-avatar {
  border-radius: 9999px !important;
}

.workspace-center-panel-enter-active,
.workspace-center-panel-leave-active {
  transition: opacity 120ms ease, transform 120ms ease;
}

.workspace-center-panel-enter-from,
.workspace-center-panel-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.99);
}

@media (prefers-reduced-motion: reduce) {
  .workspace-center-panel-enter-active,
  .workspace-center-panel-leave-active {
    transition: none;
  }
}
</style>
