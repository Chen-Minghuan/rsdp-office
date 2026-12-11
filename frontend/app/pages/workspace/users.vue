<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { workspaceOwnerLabel, type WorkspaceType } from '~/utils/workspaceType'

interface WorkspaceUserItem {
  userId: string
  username: string
  displayName: string
  role: string
  source: string | null
  status: string
  productEntryEnabled: boolean
  createdAt: string | null
}

const api = useOfficeApi()
const { me, user: currentUser } = useAuth()
const authorized = ref(false)
const checking = ref(true)
const workspaceName = ref('')
const workspaceId = ref('')
const workspaceType = ref<WorkspaceType>('DEALER')
const users = ref<WorkspaceUserItem[]>([])
const loading = ref(false)
const error = ref('')
const notice = ref('')

const newUsername = ref('')
const newDisplayName = ref('')
const newPassword = ref('')
const creating = ref(false)

/** 公共库（主项目全库商品）工作区级开关，主号控制，全工作区即时生效。 */
const sharedCatalogEnabled = ref(true)
const catalogSaving = ref(false)
const entrySaving = ref('')

onMounted(async () => {
  checking.value = true
  try {
    if (!authEnabled) { authorized.value = true }
    else {
      const user = await me()
      authorized.value = user?.role === 'DEALER'
    }
    if (authorized.value) await loadAll()
  } finally {
    checking.value = false
  }
})

async function loadAll() {
  loading.value = true
  error.value = ''
  try {
    const workspace = await api.getMyWorkspace()
    workspaceId.value = workspace.workspaceId
    workspaceName.value = workspace.name
    workspaceType.value = workspace.workspaceType ?? 'DEALER'
    users.value = await api.listWorkspaceUsers()
    const catalog = await api.getSharedCatalogStatus()
    sharedCatalogEnabled.value = catalog.workspaceEnabled
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '工作区数据加载失败'
  } finally {
    loading.value = false
  }
}

/** 主号切换工作区级公共库开关：关闭后全工作区仅见本厂产品（服务端强制）。 */
async function toggleSharedCatalog() {
  if (catalogSaving.value) return
  catalogSaving.value = true
  error.value = ''
  notice.value = ''
  try {
    const status = await api.setWorkspaceSharedCatalog(!sharedCatalogEnabled.value)
    sharedCatalogEnabled.value = status.workspaceEnabled
    notice.value = status.workspaceEnabled
      ? '已开启公共库：全工作区（含负责人/协作者）可在商品库看到主项目全库商品'
      : '已关闭公共库：全工作区仅显示本厂产品，成员跟随此设置'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '公共库开关切换失败'
  } finally {
    catalogSaving.value = false
  }
}

async function createUser() {
  error.value = ''
  notice.value = ''
  creating.value = true
  try {
    await api.createWorkspaceUser({
      username: newUsername.value.trim(),
      displayName: newDisplayName.value.trim(),
      password: newPassword.value,
      source: 'DEALER_STAFF',
    })
    notice.value = `已开通账号 ${newUsername.value.trim()}，可被拉入本工作区项目`
    newUsername.value = ''
    newDisplayName.value = ''
    newPassword.value = ''
    await loadAll()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '开户失败'
  } finally {
    creating.value = false
  }
}

async function toggleProductEntry(user: WorkspaceUserItem) {
  if (entrySaving.value) return
  entrySaving.value = user.userId
  error.value = ''
  notice.value = ''
  try {
    const enabled = !user.productEntryEnabled
    await api.setWorkspaceProductEntry(user.userId, enabled)
    user.productEntryEnabled = enabled
    notice.value = `已${enabled ? '授予' : '撤销'} ${user.displayName} 的商品录入权限`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '修改商品录入权限失败'
  } finally {
    entrySaving.value = ''
  }
}

function sourceLabel(source: string | null) {
  if (source === 'FACTORY_SALES') return '厂家业务员'
  if (source === 'DEALER_STAFF') return '经销商员工'
  return '—'
}

function formatTime(value: string | null) {
  return value ? value.replace('T', ' ').slice(0, 16) : '—'
}
</script>

<template>
  <div class="mx-auto w-full max-w-4xl p-6">
    <header class="mb-4">
      <h1 class="text-lg font-bold">工作区账号</h1>
      <p class="mt-1 text-xs text-muted">经销商主号可开通本区员工账号。厂家业务员由系统管理员开户，分配后可在项目中添加。</p>
    </header>

    <p v-if="checking" class="text-sm text-muted">正在核验工作区主号身份…</p>
    <p v-else-if="!authorized" class="border border-line bg-white px-4 py-6 text-sm text-muted">请使用工作区主号管理成员账号。</p>

    <template v-else>
      <p v-if="workspaceName" class="mb-3 text-sm text-muted">当前工作区：<span class="font-semibold text-ink">{{ workspaceName }}</span></p>

      <section class="mb-5 border border-line bg-white p-4" aria-label="公共库开关">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="text-sm font-semibold">公共库（主项目全库商品）</h2>
            <p class="mt-1 text-xs text-muted">
              开启后全工作区（含负责人/协作者）可在商品库与排版选品中看到主项目全库商品（别家价格不可见）；关闭后全工作区仅显示本厂产品，即时生效。开关仅主号可设置，成员跟随此设置。
            </p>
          </div>
          <label class="inline-flex cursor-pointer select-none items-center gap-2 text-sm">
            <input
              type="checkbox"
              class="h-4 w-4 accent-[#8c6a4a]"
              :checked="sharedCatalogEnabled"
              :disabled="catalogSaving || loading"
              @change="toggleSharedCatalog"
            >
            {{ sharedCatalogEnabled ? '已开启' : '已关闭' }}
          </label>
        </div>
      </section>

      <PricingCoefficientPanel v-if="authEnabled && workspaceId && workspaceType === 'DEALER' && currentUser?.role === 'DEALER'"
        :key="`pricing:${currentUser.userId}:${workspaceId}`" class="mb-5" scope="workspace" :target-id="workspaceId" />

      <DealerOversightGrantsPanel v-if="authEnabled && workspaceId && workspaceType === 'DEALER'"
        :key="workspaceId" :workspace-id="workspaceId" />

      <form v-if="workspaceType === 'DEALER' && workspaceName" class="mb-5 border border-line bg-white p-4" @submit.prevent="createUser">
        <h2 class="mb-3 text-sm font-semibold">开通经销商员工账号</h2>
        <div class="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto]">
          <input v-model="newUsername" class="border border-line bg-white px-2 py-1.5 text-sm" placeholder="用户名（登录用）" aria-label="新账号用户名" maxlength="32">
          <input v-model="newDisplayName" class="border border-line bg-white px-2 py-1.5 text-sm" placeholder="显示名称" aria-label="新账号显示名称" maxlength="64">
          <input v-model="newPassword" type="password" class="border border-line bg-white px-2 py-1.5 text-sm" placeholder="初始密码（至少 6 位）" aria-label="新账号初始密码">
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="creating">{{ creating ? '开通中…' : '开通' }}</button>
        </div>
      </form>

      <p v-if="error" role="alert" class="mb-2 text-xs text-red-700">{{ error }}</p>
      <p v-if="notice" class="mb-2 text-xs text-green">{{ notice }}</p>

      <div class="border border-line bg-white">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-line text-left text-xs text-muted">
              <th class="px-3 py-2 font-medium">用户名</th>
              <th class="px-3 py-2 font-medium">显示名称</th>
              <th class="px-3 py-2 font-medium">系统角色</th>
              <th class="px-3 py-2 font-medium">来源</th>
              <th class="px-3 py-2 font-medium">状态</th>
              <th class="px-3 py-2 font-medium">商品录入与编辑</th>
              <th class="px-3 py-2 font-medium">创建时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="loading"><td colspan="7" class="px-3 py-4 text-center text-xs text-muted">加载中…</td></tr>
            <tr v-else-if="!users.length"><td colspan="7" class="px-3 py-4 text-center text-xs text-muted">暂无账号</td></tr>
            <tr v-for="user in users" :key="user.userId" class="border-b border-line last:border-b-0">
              <td class="px-3 py-2 font-medium">{{ user.username }}</td>
              <td class="px-3 py-2">{{ user.displayName }}</td>
              <td class="px-3 py-2"><span class="text-xs" :class="user.role === 'DEALER' ? 'text-bronze-dark font-semibold' : 'text-muted'">{{ user.role === 'DEALER' ? workspaceOwnerLabel(workspaceType) : '工作区成员' }}</span></td>
              <td class="px-3 py-2 text-xs text-muted">{{ user.role === 'DEALER' ? '—' : sourceLabel(user.source) }}</td>
              <td class="px-3 py-2"><span class="text-xs" :class="user.status === 'active' ? 'text-green' : 'text-red-700'">{{ user.status === 'active' ? '在用' : '已停用' }}</span></td>
              <td class="px-3 py-2">
                <span v-if="user.role === 'DEALER'" class="text-xs text-muted">主号可录入</span>
                <span v-else-if="user.source === 'FACTORY_SALES'" class="text-xs text-muted">不可录入</span>
                <button v-else type="button" role="switch" :aria-label="`${user.displayName} 的商品录入权限`"
                  :aria-checked="Boolean(user.productEntryEnabled)" :disabled="Boolean(entrySaving)"
                  class="rounded border border-line px-2 py-1 text-xs disabled:opacity-50"
                  @click="toggleProductEntry(user)">
                  {{ entrySaving === user.userId ? '保存中' : user.productEntryEnabled ? '已授权' : '未授权' }}
                </button>
              </td>
              <td class="px-3 py-2 text-xs text-muted">{{ formatTime(user.createdAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
