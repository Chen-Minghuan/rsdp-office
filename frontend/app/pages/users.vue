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
type WorkspaceItem = (typeof workspaces.value)[number]
const selectedWorkspaceId = ref('')
const selectedWorkspace = computed(() => workspaces.value.find(item => item.workspaceId === selectedWorkspaceId.value))
const factories = computed(() => workspaces.value.filter(item => item.workspaceType === 'FACTORY'))
const orderedWorkspaces = computed(() => [
  ...workspaces.value.filter(item => item.workspaceType === 'DEALER'), ...factories.value,
])
const salespeople = ref<Awaited<ReturnType<typeof api.listAdminSalespeople>>>([])
type Salesperson = (typeof salespeople.value)[number]
const selectedAccounts = computed(() => {
  const area = selectedWorkspace.value
  if (!area) return []
  const salesIds = new Set(salespeople.value.map(person => person.userId))
  return users.value.filter(account => account.userId === area.ownerUserId
    || (account.workspaceId === area.workspaceId && (account.role === 'DATA_ENTRY' || salesIds.has(account.userId))))
    .sort((a, b) => Number(b.userId === area.ownerUserId) - Number(a.userId === area.ownerUserId))
})
const entryForm = reactive({ workspaceId: '', username: '', displayName: '', password: '' })
const savingEntry = ref(false)
const salesForm = reactive({ workspaceId: '', username: '', displayName: '', password: '' })
const savingSales = ref(false)
const revokingId = ref('')

function selectWorkspace(id: string) {
  selectedWorkspaceId.value = id
  revokingId.value = ''
}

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
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '工作区账号加载失败'
  } finally {
    loading.value = false
  }
}

async function loadWorkspaces() {
  try {
    workspaces.value = await api.listAdminWorkspaces()
    if (!selectedWorkspace.value) selectWorkspace(orderedWorkspaces.value[0]?.workspaceId ?? '')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '工作区列表加载失败'
  }
}

async function createWorkspace() {
  error.value = ''
  notice.value = ''
  creatingWorkspace.value = true
  try {
    const created = await api.createAdminWorkspace({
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
    selectWorkspace(created.workspaceId)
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

async function setVisibility(dealer: WorkspaceItem, salesperson: Salesperson, visible: boolean) {
  if (savingSales.value || loading.value) return
  if (!visible && revokingId.value !== salesperson.userId) return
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

async function refreshAccounts() {
  await Promise.all([loadUsers(), loadWorkspaces()])
}

function formatTime(value: string | null) {
  return value ? value.replace('T', ' ').slice(0, 16) : '—'
}

function roleLabel(account: AdminUserItem, area: WorkspaceItem) {
  if (account.userId === area.ownerUserId) return workspaceOwnerLabel(area.workspaceType)
  return account.role === 'DATA_ENTRY' ? '数据录入员' : '厂家业务员'
}

function officeFactoryName(person: Salesperson) {
  return factories.value.find(factory => factory.workspaceId === person.workspaceId)?.name
}
</script>

<template>
  <div class="mx-auto w-full max-w-4xl p-6">
    <header class="mb-4">
      <h1 class="text-lg font-bold">经销区管理</h1>
      <p class="mt-1 text-xs text-muted">选择经销区查看主号和厂家业务员分配。员工账号由各区主号管理。</p>
    </header>

    <p v-if="checking" class="text-sm text-muted">正在核验管理员身份…</p>
    <p v-else-if="!authorized" class="border border-line bg-white px-4 py-6 text-sm text-muted">只有系统管理员可以管理经销区。</p>

    <template v-else>
      <p v-if="error" role="alert" class="mb-3 text-sm text-red-700">{{ error }}</p>
      <p v-if="notice" role="status" class="mb-3 text-sm text-green">{{ notice }}</p>
      <h2 class="mb-2 text-sm font-semibold">经销区与工厂工作区</h2>
      <div v-if="workspaces.length" class="mb-5 overflow-x-auto border border-line bg-white">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-line text-left text-xs text-muted">
              <th class="px-3 py-2 font-medium">工作区</th>
              <th class="px-3 py-2 font-medium">类型</th>
              <th class="px-3 py-2 font-medium">工作区主号</th>
              <th class="px-3 py-2 font-medium">账号数</th>
              <th class="px-3 py-2 font-medium">项目数</th>
              <th class="px-3 py-2 font-medium">管理</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="workspace in orderedWorkspaces" :key="workspace.workspaceId" class="border-b border-line last:border-b-0" :class="{ 'bg-accent-tint': selectedWorkspaceId === workspace.workspaceId }">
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
              <td class="px-3 py-2">
                <button type="button" class="whitespace-nowrap text-xs font-semibold text-bronze-dark hover:underline"
                  :aria-label="`管理 ${workspace.name}`" :aria-pressed="selectedWorkspaceId === workspace.workspaceId"
                  @click="selectWorkspace(workspace.workspaceId)">{{ selectedWorkspaceId === workspace.workspaceId ? '当前工作区' : '查看管理' }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p v-else-if="!loading" class="mb-5 border border-line p-4 text-sm text-muted">暂无工作区</p>
      <section v-if="selectedWorkspace" :key="selectedWorkspace.workspaceId" class="mb-5 border border-line bg-white p-4" aria-label="当前工作区管理">
        <header class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-semibold">{{ selectedWorkspace.name }}</h2>
          <NuxtLink v-if="selectedWorkspace.workspaceType === 'DEALER'" to="/admin/oversight" class="text-xs font-medium text-bronze-dark hover:underline">经销区监管</NuxtLink>
        </header>

        <div v-if="selectedAccounts.length" class="overflow-x-auto">
          <table class="w-full text-sm" aria-label="本工作区由管理员管理的账号">
            <thead>
              <tr class="border-b border-line text-left text-xs text-muted">
                <th class="p-2 font-medium">账号</th>
                <th class="p-2 font-medium">用户名</th>
                <th class="p-2 font-medium">账号身份</th>
                <th class="p-2 font-medium">状态</th>
                <th class="p-2 font-medium">最近登录</th>
                <th class="p-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="account in selectedAccounts" :key="account.userId" class="border-b border-line last:border-b-0">
                <td class="p-2 font-medium">{{ account.username }}</td>
                <td class="p-2">{{ account.displayName }}</td>
                <td class="p-2 text-xs">{{ roleLabel(account, selectedWorkspace) }}</td>
                <td class="p-2 text-xs" :class="account.status === 'active' ? 'text-green' : 'text-red-700'">{{ account.status === 'active' ? '在用' : '已停用' }}</td>
                <td class="p-2 text-xs text-muted">{{ formatTime(account.lastLoginAt) }}</td>
                <td class="p-2"><AccountActions :user="account" scope="admin" :can-delete="account.userId !== selectedWorkspace.ownerUserId" @changed="refreshAccounts" /></td>
              </tr>
            </tbody>
          </table>
        </div>

        <section v-if="authEnabled && selectedWorkspace.workspaceType === 'DEALER'" class="mt-4 border-t border-line pt-3" aria-label="本区厂家业务员分配">
          <h3 class="text-sm font-semibold">本区厂家业务员分配</h3>
          <p v-if="!salespeople.length" class="mt-2 text-xs text-muted">暂无厂家业务员。</p>
          <ul v-else class="mt-1 divide-y divide-line text-sm">
            <li v-for="person in salespeople" :key="person.userId" class="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{{ person.displayName }} <span class="text-xs text-muted">（{{ person.username }}）{{ officeFactoryName(person) }}</span></span>
              <div v-if="revokingId === person.userId && person.dealerWorkspaceIds.includes(selectedWorkspace.workspaceId)" class="flex flex-wrap items-center gap-3 text-xs">
                <span class="text-red-700">撤销会移除该业务员在本区项目中的协作关系。</span>
                <button class="text-red-700" :disabled="savingSales" @click="setVisibility(selectedWorkspace, person, false)">确认撤销</button>
                <button class="text-muted" :disabled="savingSales" @click="revokingId = ''">取消</button>
              </div>
              <div v-else-if="person.dealerWorkspaceIds.includes(selectedWorkspace.workspaceId)" class="flex gap-3 text-xs">
                <span class="text-green">已分配</span>
                <button class="text-red-700" :disabled="savingSales || loading" @click="revokingId = person.userId">撤销可见</button>
              </div>
              <button v-else class="border border-line px-2 py-1 text-xs text-bronze-dark disabled:opacity-50"
                :disabled="savingSales || loading || person.status !== 'active'" @click="setVisibility(selectedWorkspace, person, true)">分配可见</button>
            </li>
          </ul>
        </section>
      </section>

      <form class="mb-5 border border-line bg-white p-4" @submit.prevent="createWorkspace">
        <h2 class="mb-1 text-sm font-semibold">创建工作区 <span class="ml-2 text-xs font-normal text-muted">{{ workspaces.length }} / 20</span></h2>
        <p class="mb-3 text-xs text-muted">经销商主号可开通本区员工账号、创建项目并指定负责人。</p>
        <div class="grid gap-2 md:grid-cols-3">
          <input v-model="wsName" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="工作区名称" aria-label="工作区名称" maxlength="200">
          <select v-model="wsType" class="border border-line bg-white px-2 py-1.5 text-sm" aria-label="工作区类型">
            <option value="DEALER">经销商工作区</option>
            <option value="FACTORY">工厂工作区</option>
          </select>
          <input v-model="wsOwnerUsername" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="主号账号（登录用）" aria-label="主号账号" maxlength="32">
          <input v-model="wsOwnerDisplayName" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="主号用户名" aria-label="主号用户名" maxlength="64">
          <input v-model="wsOwnerPassword" type="password" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" placeholder="主号初始密码（至少 6 位）" aria-label="主号初始密码">
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="creatingWorkspace || workspaces.length >= 20">{{ creatingWorkspace ? '创建中…' : '创建工作区' }}</button>
        </div>
      </form>

      <section v-if="authEnabled" class="mb-5 border border-line bg-white p-4" aria-label="厂家业务员管理">
        <h2 class="text-sm font-semibold">厂家业务员</h2>
        <p class="mt-1 text-xs text-muted">开户后，先分配可见的经销商。业务员只有被添加到具体项目后才能参与该项目。</p>
        <form v-if="factories.length" class="mt-3 grid gap-2 md:grid-cols-3" @submit.prevent="createSalesperson">
          <select v-model="salesForm.workspaceId" class="min-w-0 border border-line bg-white px-2 py-1.5 text-sm" required aria-label="业务员所属工厂">
            <option disabled value="">请选择所属工厂</option>
            <option v-for="factory in factories" :key="factory.workspaceId" :value="factory.workspaceId">{{ factory.name }}（{{ factory.ownerUsername }}）</option>
          </select>
          <input v-model.trim="salesForm.username" class="min-w-0 border border-line px-2 py-1.5 text-sm" aria-label="业务员账号" placeholder="账号（登录用）" maxlength="32" required>
          <input v-model.trim="salesForm.displayName" class="min-w-0 border border-line px-2 py-1.5 text-sm" aria-label="业务员用户名" placeholder="用户名" maxlength="64" required>
          <input v-model="salesForm.password" type="password" autocomplete="new-password" class="min-w-0 border border-line px-2 py-1.5 text-sm md:col-span-2" aria-label="业务员初始密码" placeholder="初始密码（至少 6 位）" minlength="6" required>
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="savingSales">开通厂家业务员</button>
        </form>
        <p v-else class="mt-3 text-xs text-muted">请先创建工厂工作区，再开通业务员账号。</p>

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
          <input v-model.trim="entryForm.username" aria-label="录入员账号" placeholder="账号（登录用）" maxlength="32" autocomplete="off"
            required :disabled="savingEntry" class="min-w-0 border border-line px-2 py-1.5 text-sm">
          <input v-model.trim="entryForm.displayName" aria-label="录入员用户名" placeholder="用户名" maxlength="64"
            required :disabled="savingEntry" class="min-w-0 border border-line px-2 py-1.5 text-sm">
          <input v-model="entryForm.password" aria-label="录入员初始密码" placeholder="初始密码（至少 6 位）" type="password" autocomplete="new-password" minlength="6"
            required :disabled="savingEntry" class="min-w-0 border border-line px-2 py-1.5 text-sm">
          <button class="bg-bronze px-3 py-1.5 text-sm text-white disabled:opacity-50" :disabled="savingEntry || !entryForm.workspaceId">{{ savingEntry ? '正在开通…' : '开通数据录入员' }}</button>
        </form>
        <p v-else class="mt-2 text-xs text-muted">请先创建工作区，供新商品记录来源。</p>
      </section>

    </template>
  </div>
</template>
