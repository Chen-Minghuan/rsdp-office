<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'

withDefaults(defineProps<{
  /** 列表页由常驻侧栏提供创建入口，其他场景继续使用弹窗。 */
  externalCreateEntry?: boolean
}>(), { externalCreateEntry: false })

const workspace = useWorkspaceStore()
const auth = useAuth()
const { isProjectWorkflow } = useWorkspaceNavigation()
const { canCreateProject, user } = auth
const showCreate = ref(false)
const retrying = ref(false)
const loading = computed(() => retrying.value || workspace.loading || (!workspace.initialized && !workspace.error))
const isAdmin = computed(() => authEnabled && auth.user.value?.role === 'ADMIN')

async function retry() {
  retrying.value = true
  try { await workspace.refresh(isProjectWorkflow.value) } finally { retrying.value = false }
}
</script>

<template>
  <section class="grid flex-1 place-items-center bg-bg p-6" data-testid="project-empty-state">
    <div class="w-full max-w-md border border-line bg-white p-8 text-center">
      <template v-if="loading">
        <AppIcon name="folder" size="8" class="mx-auto mb-4 text-muted" />
        <h1 class="text-lg font-semibold">正在加载项目</h1>
        <p class="mt-2 text-sm text-muted">正在读取当前账号可访问的项目与楼层…</p>
      </template>
      <template v-else-if="workspace.error">
        <AppIcon name="warning" size="8" class="mx-auto mb-4 text-bronze" />
        <h1 class="text-lg font-semibold">项目列表暂时不可用</h1>
        <p class="mt-2 text-sm text-red-700" role="alert">{{ workspace.error }}</p>
        <button type="button" class="mt-5 border border-line bg-white px-5 py-2 text-sm font-semibold hover:bg-cream" @click="retry">重新加载</button>
      </template>
      <template v-else>
        <AppIcon name="folder" size="8" class="mx-auto mb-4 text-muted" />
        <h1 class="text-lg font-semibold">{{ isAdmin ? '系统暂无项目' : '暂无可访问项目' }}</h1>
        <p v-if="isAdmin" class="mt-2 text-sm leading-6 text-muted">管理员可巡查全部工作区的项目；当前系统还没有已创建的项目。</p>
        <p v-else-if="canCreateProject" class="mt-2 text-sm leading-6 text-muted">创建项目并分配成员后，即可按楼层上传图纸并开始空间设计。</p>
        <p v-else class="mt-2 text-sm leading-6 text-muted">{{ user?.workspaceType === 'FACTORY' ? '加入经销区的项目后，即可在这里查看。' : '请联系经销商或项目负责人创建项目并邀请你。' }}</p>
        <button v-if="canCreateProject && !externalCreateEntry" type="button" class="mt-5 bg-bronze px-5 py-2.5 text-sm font-semibold text-white hover:bg-bronze-dark" @click="showCreate = true">新建项目</button>
      </template>
    </div>
    <ProjectCreateDialog v-if="showCreate && canCreateProject && !externalCreateEntry" @close="showCreate = false" />
  </section>
</template>
