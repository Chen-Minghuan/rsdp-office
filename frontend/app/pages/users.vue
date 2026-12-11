<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import { workspaceOwnerLabel, workspaceTypeLabel, type WorkspaceType } from '~/utils/workspaceType'

interface AdminUserItem {
  userId: string
  username: string
  displayName: string
  role: string
  workspaceId?: string | null
  status: string
  lastLoginAt: string | null
  createdAt: string | null
}

const api = useOfficeApi()
const { me } = useAuth()
const authorized = ref(false)
const checking = ref(true)
const users = ref<AdminUserItem[]>([])
const workspaces = ref<Awaited<ReturnType<typeof api.listAdminWorkspaces>>>([])
const loading = ref(false)
const error = ref('')
const notice = ref('')

const wsName = ref('')
const wsType = ref<WorkspaceType>('DEALER')
const wsOwnerUsername = ref('')
const wsOwnerDisplayName = ref('')
const wsOwnerPassword = ref('')
const creatingWorkspace = ref(false)
const editingWorkspaceId = ref('')
const editedWorkspaceType = ref<WorkspaceType>('DEALER')
const savingWorkspaceType = ref(false)
const workspaceTypeByOwnerId = computed(() =>
  new Map(workspaces.value.map(workspace => [workspace.ownerUserId, workspace.workspaceType])),
)
type WorkspaceItem = (typeof workspaces.value)[number]

const factories = computed(() => workspaces.value.filter(item => item.workspaceType === 'FACTORY'))
const dealers = computed(() => workspaces.value.filter(item => item.workspaceType === 'DEALER'))
const salespeople = ref<Awaited<ReturnType<typeof api.listAdminSalespeople>>>([])
const selectedSalespersonId = ref('')
const selectedSalesperson = computed(() => salespeople.value.find(item => item.userId === selectedSalespersonId.value))
const entryForm = reactive({ workspaceId: '', username: '', displayName: '', password: '' })
const savingEntry = ref(false)
const salesForm = reactive({ workspaceId: '', username: '', displayName: '', password: '' })
const savingSales = ref(false)
const revokingId = ref('')

const resettingId = ref('')
const resetPassword = ref('')
const resetting = ref(false)
const busyUserId = ref('')
const deletingId = ref('')
const deleting = ref(false)

onMounted(async () => {
  checking.value = true
  try {
    if (!authEnabled) { authorized.value = true }
    else {
      const user = await me()
      authorized.value = user?.role === 'ADMIN'
    }
    if (authorized.value) await Promise.all([loadUsers(), loadWorkspaces()])
  } finally {
    checking.value = false
  }
})

async function loadUsers() {
  loading.value = true
  error.value = ''
  // 账号被删除后可能自动切换到另一位业务员，旧确认不能沿用。
  revokingId.value = ''
  try {
    const [accounts, sales] = await Promise.all([api.listAdminUsers(), authEnabled ? api.listAdminSalespeople() : Promise.resolve([])])
    users.value = accounts
    salespeople.value = sales
    if (!selectedSalesperson.value) selectedSalespersonId.value = sales[0]?.userId ?? ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '用户列表加载失败'
  } finally {
    loading.value = false
  }
}

async function loadWorkspaces() {
  try {
    workspaces.value = await api.listAdminWorkspaces()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '工作区列表加载失败'
  }
}

async function createWorkspace() {
  error.value = ''
  notice.value = ''
  creatingWorkspace.value = true
  try {
    await api.createAdminWorkspace({
      name: wsName.value.trim(),
      workspaceType: wsType.value,
      ownerUsername: wsOwnerUsername.value.trim(),
      ownerDisplayName: wsOwnerDisplayName.value.trim(),
      ownerPassword: wsOwnerPassword.value,
    })
    notice.value = `已创建${workspaceTypeLabel(wsType.value)}「${wsName.value.trim()}」及主号 ${wsOwnerUsername.value.trim()}`
    wsName.value = ''
    wsOwnerUsername.value = ''
    wsOwnerDisplayName.value = ''
    wsOwnerPassword.value = ''
    await Promise.all([loadWorkspaces(), loadUsers()])
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '创建工作区失败'
  } finally {
    creatingWorkspace.value = false
  }
}

function startWorkspaceTypeEdit(workspace: WorkspaceItem) {
  editingWorkspaceId.value = workspace.workspaceId
  editedWorkspaceType.value = workspace.workspaceType
}

async function saveWorkspaceType() {
  const workspaceId = editingWorkspaceId.value
  if (!workspaceId || savingWorkspaceType.value) return
  error.value = ''
  notice.value = ''
  savingWorkspaceType.value = true
  try {
    const updated = await api.updateAdminWorkspaceType(workspaceId, editedWorkspaceType.value)
    workspaces.value = workspaces.value.map(workspace => workspace.workspaceId === workspaceId ? updated : workspace)
    editingWorkspaceId.value = ''
    notice.value = `「${updated.name}」已设置为${workspaceTypeLabel(updated.workspaceType)}`
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '工作区类型更新失败'
  } finally {
    savingWorkspaceType.value = false
  }
}

async function createDataEntryUser() {
  if (savingEntry.value) return
  error.value = ''
  notice.value = ''
  savingEntry.value = true
  try {
    const created = await api.createAdminDataEntryUser({ ...entryForm })
    entryForm.username = ''
    entryForm.displayName = ''
    entryForm.password = ''
    notice.value = `已开通数据录入员 ${created.username}，登录后可维护对应商品库的资料和价格。`
    await Promise.all([loadUsers(), loadWorkspaces()])
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '数据录入员开户失败'
  } finally {
    savingEntry.value = false
  }
}

async function createSalesperson() {
  if (savingSales.value) return
  error.value = ''
  notice.value = ''
  savingSales.value = true
  try {
    const created = await api.createAdminSalesperson({ ...salesForm })
    selectedSalespersonId.value = created.userId
    revokingId.value = ''
    salesForm.username = ''
    salesForm.displayName = ''
    salesForm.password = ''
    notice.value = `已开通厂家业务员 ${created.username}，请选择可见的经销商。`
    await Promise.all([loadUsers(), loadWorkspaces()])
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '厂家业务员开户失败'
  } finally {
    savingSales.value = false
  }
}

async function setVisibility(dealer: WorkspaceItem, visible: boolean) {
  const salesperson = selectedSalesperson.value
  if (!salesperson || savingSales.value || loading.value) return
  if (!visible && revokingId.value !== dealer.workspaceId) return
  error.value = ''
  notice.value = ''
  savingSales.value = true
  try {
    await api.setSalespersonVisibility(salesperson.userId, dealer.workspaceId, visible)
    revokingId.value = ''
    notice.value = visible
      ? `「${dealer.name}」可在项目中添加 ${salesperson.displayName}。`
      : `已撤销「${dealer.name}」对 ${salesperson.displayName} 的可见权限，并移除本区项目中的协作关系。`
    await loadUsers()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '更新可见范围失败'
  } finally {
    savingSales.value = false
  }
}

async function toggleStatus(user: AdminUserItem) {
  error.value = ''
  notice.value = ''
  busyUserId.value = user.userId
  try {
    const next = user.status === 'active' ? 'disabled' : 'active'
    await api.updateAdminUserStatus(user.userId, next)
    notice.value = next === 'disabled' ? `已停用 ${user.username}，其会话已失效` : `已启用 ${user.username}`
    await loadUsers()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '状态更新失败'
  } finally {
    busyUserId.value = ''
  }
}

function startReset(user: AdminUserItem) {
  resettingId.value = user.userId
  resetPassword.value = ''
  deletingId.value = ''
  error.value = ''
  notice.value = ''
}

function startDelete(user: AdminUserItem) {
  deletingId.value = user.userId
  resettingId.value = ''
  error.value = ''
  notice.value = ''
}

async function confirmDelete(user: AdminUserItem) {
  error.value = ''
  deleting.value = true
  try {
    await api.deleteAdminUser(user.userId)
    notice.value = `已删除账号 ${user.username}`
    deletingId.value = ''
    await loadUsers()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '删除账号失败'
  } finally {
    deleting.value = false
  }
}

async function confirmReset(user: AdminUserItem) {
  error.value = ''
  resetting.value = true
  try {
    await api.resetAdminUserPassword(user.userId, resetPassword.value)
    notice.value = `已重置 ${user.username} 的密码，其会话已失效`
    resettingId.value = ''
    resetPassword.value = ''
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '重置密码失败'
  } finally {
    resetting.value = false
  }
}

function formatTime(value: string | null) {
  return value ? value.replace('T', ' ').slice(0, 16) : '—'
}

function roleLabel(user: AdminUserItem) {
  if (user.role === 'ADMIN') return '系统管理员'
  if (user.role === 'DATA_ENTRY') return '数据录入员'
  if (user.role === 'DEALER') return workspaceOwnerLabel(workspaceTypeByOwnerId.value.get(user.userId))
  if (salespeople.value.some(person => person.userId === user.userId)) return '厂家业务员'
  if (dealers.value.some(dealer => dealer.workspaceId === user.workspaceId)) return '经销商员工'
  return user.workspaceId ? '工作区成员' : '未分配工作区'
}
</script>

<template>
  <div class="mx-auto w-full max-w-4xl p-6">
    <header class="mb-4">
      <h1 class="text-lg font-bold">用户管理</h1>
      <p class="mt-1 text-xs text-muted">系统管理员管理工厂和经销商的办公工作区及账号。项目角色在各项目中分配。</p>
    </header>

    <p v-if="checking" class="text-sm text-muted">正在核验管理员身份…</p>
    <p v-else-if="!authorized" class="border border-line bg-white px-4 py-6 text-sm text-muted">无权访问：只有系统管理员可以管理用户。</p>

    <template v-else>
      <form class="mb-5 border border-line bg-white p-4" @submit.prevent="createWorkspace">
        <h2 class="mb-1 text-sm font-semibold">创建工作区 <span class="ml-2 text-xs font-normal text-muted">{{ workspaces.length }} / 20</span></h2>
        <p class="mb-3 text-xs text-muted">经销商主号可开通本区员工账号、创建项目并指定负责人。</p>
        <div class="grid gap-2 md:grid-cols-3">
          <input v-model="wsName" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="工作区名称" aria-label="工作区名称" maxlength="200">
          <select v-model="wsType" class="border border-line bg-white px-2 py-1.5 text-sm" aria-label="工作区类型">
            <option value="DEALER">经销商工作区</option>
            <option value="FACTORY">工厂工作区</option>
          </select>
          <input v-model="wsOwnerUsername" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="主号用户名（登录用）" aria-label="主号用户名" maxlength="32">
          <input v-model="wsOwnerDisplayName" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="主号显示名称" aria-label="主号显示名称" maxlength="64">
          <input v-model="wsOwnerPassword" type="password" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="主号初始密码（至少 6 位）" aria-label="主号初始密码">
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="creatingWorkspace || workspaces.length >= 20">{{ creatingWorkspace ? '创建中…' : '创建工作区' }}</button>
        </div>
      </form>

      <div v-if="workspaces.length" class="mb-5 border border-line bg-white">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-line text-left text-xs text-muted">
              <th class="px-3 py-2 font-medium">工作区</th>
              <th class="px-3 py-2 font-medium">类型</th>
              <th class="px-3 py-2 font-medium">工作区主号</th>
              <th class="px-3 py-2 font-medium">账号数</th>
              <th class="px-3 py-2 font-medium">项目数</th>
              <th class="px-3 py-2 font-medium">创建时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="workspace in workspaces" :key="workspace.workspaceId" class="border-b border-line last:border-b-0">
              <td class="px-3 py-2 font-medium">{{ workspace.name }}</td>
              <td class="px-3 py-2">
                <div v-if="editingWorkspaceId === workspace.workspaceId" class="flex flex-wrap items-center gap-2">
                  <select v-model="editedWorkspaceType" class="border border-line bg-white px-2 py-1 text-xs" :aria-label="'修改 ' + workspace.name + ' 的工作区类型'" :disabled="savingWorkspaceType">
                    <option value="DEALER">经销商工作区</option>
                    <option value="FACTORY">工厂工作区</option>
                  </select>
                  <button class="text-xs text-bronze-dark" :disabled="savingWorkspaceType" @click="saveWorkspaceType">保存</button>
                  <button class="text-xs text-muted" :disabled="savingWorkspaceType" @click="editingWorkspaceId = ''">取消</button>
                </div>
                <template v-else>
                  {{ workspaceTypeLabel(workspace.workspaceType) }}
                  <button class="ml-1 text-xs text-bronze-dark" :disabled="savingWorkspaceType" @click="startWorkspaceTypeEdit(workspace)">修改</button>
                </template>
              </td>
              <td class="px-3 py-2">{{ workspace.ownerDisplayName }}（{{ workspace.ownerUsername }}）<span v-if="workspace.ownerStatus !== 'active'" class="ml-1 text-xs text-red-700">已停用</span></td>
              <td class="px-3 py-2 text-xs text-muted">{{ workspace.userCount }}</td>
              <td class="px-3 py-2 text-xs text-muted">{{ workspace.projectCount }}</td>
              <td class="px-3 py-2 text-xs text-muted">{{ formatTime(workspace.createdAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <section v-if="authEnabled" class="mb-5 border border-line bg-white p-4" aria-label="厂家业务员管理">
        <h2 class="text-sm font-semibold">厂家业务员</h2>
        <p class="mt-1 text-xs text-muted">开户后，先分配可见的经销商。业务员只有被添加到具体项目后才能参与该项目。</p>
        <form v-if="factories.length" class="mt-3 grid gap-2 md:grid-cols-3" @submit.prevent="createSalesperson">
          <select v-model="salesForm.workspaceId" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" required aria-label="业务员所属工厂">
            <option disabled value="">请选择所属工厂</option>
            <option v-for="factory in factories" :key="factory.workspaceId" :value="factory.workspaceId">{{ factory.name }}（{{ factory.ownerUsername }}）</option>
          </select>
          <input v-model.trim="salesForm.username" class="min-w-0 border border-line px-2 py-1.5 text-sm" aria-label="业务员用户名" placeholder="业务员用户名" maxlength="32" required>
          <input v-model.trim="salesForm.displayName" class="min-w-0 border border-line px-2 py-1.5 text-sm" aria-label="业务员显示名称" placeholder="显示名称" maxlength="64" required>
          <input v-model="salesForm.password" type="password" autocomplete="new-password" class="min-w-0 border border-line px-2 py-1.5 text-sm md:col-span-2" aria-label="业务员初始密码" placeholder="初始密码（至少 6 位）" minlength="6" required>
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="savingSales">开通厂家业务员</button>
        </form>
        <p v-else class="mt-3 text-xs text-muted">请先创建工厂工作区，再开通业务员账号。</p>

        <div v-if="salespeople.length" class="mt-4 border-t border-line pt-3">
          <label class="flex flex-wrap items-center gap-2 text-sm font-medium">
            经销商可见范围
            <select v-model="selectedSalespersonId" aria-label="选择厂家业务员" class="max-w-full border border-line bg-white px-2 py-1.5 text-sm font-normal"
              :disabled="savingSales || loading" @change="revokingId = ''">
              <option v-for="person in salespeople" :key="person.userId" :value="person.userId">
                {{ person.displayName }}（{{ person.username }}）{{ person.status === 'active' ? '' : ' · 已停用' }}
              </option>
            </select>
          </label>
          <p v-if="!dealers.length" class="mt-2 text-xs text-muted">暂无经销商工作区。</p>
          <ul v-else-if="selectedSalesperson" class="mt-2 divide-y divide-line text-sm">
            <li v-for="dealer in dealers" :key="dealer.workspaceId" class="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{{ dealer.name }} <span class="text-xs text-muted">（{{ dealer.ownerUsername }}）</span></span>
              <div v-if="revokingId === dealer.workspaceId && selectedSalesperson.dealerWorkspaceIds.includes(dealer.workspaceId)" class="flex flex-wrap items-center gap-3 text-xs">
                <span class="text-red-700">将同时移除该业务员在本区所有项目中的协作关系，重新分配不会恢复。</span>
                <button class="text-red-700" :disabled="savingSales" @click="setVisibility(dealer, false)">确认撤销</button>
                <button class="text-muted" :disabled="savingSales" @click="revokingId = ''">取消</button>
              </div>
              <div v-else-if="selectedSalesperson.dealerWorkspaceIds.includes(dealer.workspaceId)" class="flex gap-3 text-xs">
                <span class="text-green">已分配</span>
                <button class="text-red-700" :disabled="savingSales || loading" @click="revokingId = dealer.workspaceId">撤销可见</button>
              </div>
              <button v-else class="border border-line px-2 py-1 text-xs text-bronze-dark disabled:opacity-50"
                :disabled="savingSales || loading || selectedSalesperson.status !== 'active'" @click="setVisibility(dealer, true)">分配可见</button>
            </li>
          </ul>
        </div>
      </section>

      <section v-if="authEnabled" class="mb-5 border border-line bg-white p-4" aria-label="数据录入员管理">
        <h2 class="text-sm font-semibold">数据录入员</h2>
        <p class="mt-1 text-xs leading-5 text-muted">专职维护商品资料、出厂价和售价，不参与项目或报价。选择经销区后可维护经销商共享库，选择工厂后只能维护该厂商品。新商品登记在所选工作区。</p>
        <form v-if="workspaces.length" class="mt-3 grid gap-2 md:grid-cols-3" @submit.prevent="createDataEntryUser">
          <select v-model="entryForm.workspaceId" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm"
            aria-label="录入员商品来源" required :disabled="savingEntry">
            <option value="" disabled>选择商品来源工作区</option>
            <option v-for="source in workspaces" :key="source.workspaceId" :value="source.workspaceId">
              {{ source.name }}（{{ source.workspaceType === 'FACTORY' ? '工厂独立库' : '经销商共享库' }} · {{ source.ownerUsername }}）
            </option>
          </select>
          <input v-model.trim="entryForm.username" aria-label="录入员用户名" placeholder="用户名（登录用）" maxlength="32" autocomplete="off"
            required :disabled="savingEntry" class="min-w-0 border border-line px-2 py-1.5 text-sm">
          <input v-model.trim="entryForm.displayName" aria-label="录入员显示名称" placeholder="显示名称" maxlength="64"
            required :disabled="savingEntry" class="min-w-0 border border-line px-2 py-1.5 text-sm">
          <input v-model="entryForm.password" aria-label="录入员初始密码" placeholder="初始密码（至少 6 位）" type="password" autocomplete="new-password" minlength="6"
            required :disabled="savingEntry" class="min-w-0 border border-line px-2 py-1.5 text-sm">
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="savingEntry || !entryForm.workspaceId">{{ savingEntry ? '正在开通…' : '开通数据录入员' }}</button>
        </form>
        <p v-else class="mt-2 text-xs text-muted">请先创建工作区，供新商品记录来源。</p>
      </section>

      <p v-if="error" role="alert" class="mb-2 text-xs text-red-700">{{ error }}</p>
      <p v-if="notice" class="mb-2 text-xs text-green">{{ notice }}</p>

      <div class="border border-line bg-white">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-line text-left text-xs text-muted">
              <th class="px-3 py-2 font-medium">用户名</th>
              <th class="px-3 py-2 font-medium">显示名称</th>
              <th class="px-3 py-2 font-medium">账号身份</th>
              <th class="px-3 py-2 font-medium">状态</th>
              <th class="px-3 py-2 font-medium">最近登录</th>
              <th class="px-3 py-2 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="loading"><td colspan="6" class="px-3 py-4 text-center text-xs text-muted">加载中…</td></tr>
            <tr v-else-if="!users.length"><td colspan="6" class="px-3 py-4 text-center text-xs text-muted">暂无用户</td></tr>
            <tr v-for="user in users" :key="user.userId" class="border-b border-line last:border-b-0">
              <td class="px-3 py-2 font-medium">{{ user.username }}</td>
              <td class="px-3 py-2">{{ user.displayName }}</td>
              <td class="px-3 py-2"><span class="text-xs" :class="user.role === 'USER' ? 'text-muted' : 'text-bronze-dark font-semibold'">{{ roleLabel(user) }}</span>
                <span v-if="user.role === 'DATA_ENTRY'" class="block text-xs text-muted">商品来源 · {{ workspaces.find(item => item.workspaceId === user.workspaceId)?.name || '待核对' }}</span>
              </td>
              <td class="px-3 py-2"><span class="text-xs" :class="user.status === 'active' ? 'text-green' : 'text-red-700'">{{ user.status === 'active' ? '在用' : '已停用' }}</span></td>
              <td class="px-3 py-2 text-xs text-muted">{{ formatTime(user.lastLoginAt) }}</td>
              <td class="px-3 py-2">
                <span v-if="user.role === 'ADMIN'" class="text-xs text-muted">—</span>
                <template v-else>
                <div v-if="resettingId === user.userId" class="flex items-center gap-1">
                  <input v-model="resetPassword" type="password" class="w-32 border border-bronze px-2 py-1 text-xs" placeholder="新密码" :aria-label="'重置 ' + user.username + ' 的密码'" :disabled="resetting" @keydown.enter.prevent="confirmReset(user)" @keydown.esc.prevent="resettingId = ''">
                  <button class="px-2 py-1 text-xs text-bronze-dark hover:bg-cream disabled:opacity-50" :disabled="resetting" @click="confirmReset(user)">确认</button>
                  <button class="px-2 py-1 text-xs text-muted hover:bg-cream" :disabled="resetting" @click="resettingId = ''">取消</button>
                </div>
                <div v-else-if="deletingId === user.userId" class="flex items-center gap-1">
                  <span class="text-xs text-red-700">删除后不可恢复，确认？</span>
                  <button class="px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50" :disabled="deleting" @click="confirmDelete(user)">确认删除</button>
                  <button class="px-2 py-1 text-xs text-muted hover:bg-cream" :disabled="deleting" @click="deletingId = ''">取消</button>
                </div>
                <div v-else class="flex items-center gap-1">
                  <button class="px-2 py-1 text-xs text-bronze-dark hover:bg-cream disabled:opacity-50" :disabled="busyUserId === user.userId" @click="toggleStatus(user)">{{ user.status === 'active' ? '停用' : '启用' }}</button>
                  <button class="px-2 py-1 text-xs text-bronze-dark hover:bg-cream" @click="startReset(user)">重置密码</button>
                  <button class="px-2 py-1 text-xs text-red-700 hover:bg-red-50" @click="startDelete(user)">删除</button>
                </div>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
