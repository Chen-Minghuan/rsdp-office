<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import type { WorkspaceUserItem } from '~/composables/useOfficeApi'
import { isWorkspaceEmployee, type WorkspaceType } from '~/utils/workspaceType'

const api = useOfficeApi()
const { me, user: currentUser } = useAuth()
const authorized = ref(false)
const checking = ref(true)
const workspaceName = ref('')
const workspaceId = ref('')
const workspaceType = ref<WorkspaceType>('DEALER')
const isFactory = computed(() => workspaceType.value === 'FACTORY')
const employees = ref<WorkspaceUserItem[]>([])
const employeeVersion = useState('workspace-employees-version', () => 0)
const search = ref('')
const matches = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return employees.value
  return employees.value.filter(user => user.username.toLowerCase().includes(query) || user.displayName.toLowerCase().includes(query))
})
const loading = ref(false)
const error = ref('')
const notice = ref('')
const createOpen = ref(false)
const createError = ref('')
const newUsername = ref('')
const newDisplayName = ref('')
const newPassword = ref('')
const creating = ref(false)

/** 公共库（主项目全库商品）工作区级开关，主号控制，全工作区即时生效。 */
const sharedCatalogEnabled = ref<boolean>()
const catalogSaving = ref(false)
const catalogError = ref('')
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
  catalogError.value = ''
  try {
    const workspace = await api.getMyWorkspace()
    workspaceId.value = workspace.workspaceId
    workspaceName.value = workspace.name
    workspaceType.value = workspace.workspaceType ?? 'DEALER'
    await Promise.all([loadEmployees(), loadCatalog()])
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '工作区数据加载失败'
  } finally {
    loading.value = false
  }
}

async function loadEmployees() {
  const members = await api.listWorkspaceUsers()
  employees.value = members.filter(member => isWorkspaceEmployee(member, currentUser.value?.userId))
}

async function loadCatalog() {
  catalogError.value = ''
  try {
    sharedCatalogEnabled.value = (await api.getSharedCatalogStatus()).workspaceEnabled
  } catch {
    catalogError.value = '公共库加载失败'
  }
}

/** 主号切换工作区级公共库开关：关闭后全工作区仅见本厂产品（服务端强制）。 */
async function toggleSharedCatalog() {
  if (catalogSaving.value || sharedCatalogEnabled.value == null) return
  catalogSaving.value = true
  catalogError.value = ''
  try {
    const status = await api.setWorkspaceSharedCatalog(!sharedCatalogEnabled.value)
    sharedCatalogEnabled.value = status.workspaceEnabled
  } catch (cause) {
    catalogError.value = cause instanceof Error ? cause.message : '公共库开关切换失败'
  } finally {
    catalogSaving.value = false
  }
}

function closeCreate() {
  createOpen.value = false
  newUsername.value = ''
  newDisplayName.value = ''
  newPassword.value = ''
  createError.value = ''
}

async function refreshEmployees() {
  employeeVersion.value++
  notice.value = ''
  error.value = ''
  loading.value = true
  try {
    await loadEmployees()
  } catch {
    error.value = '员工列表刷新失败'
  } finally {
    loading.value = false
  }
}

async function createUser() {
  if (creating.value) return
  createError.value = ''
  creating.value = true
  try {
    const username = newUsername.value.trim()
    await api.createWorkspaceUser({
      username,
      displayName: newDisplayName.value.trim(),
      password: newPassword.value,
      source: 'DEALER_STAFF',
    })
    closeCreate()
    search.value = ''
    await refreshEmployees()
    notice.value = `已开通账号 ${username}`
  } catch (cause) {
    createError.value = cause instanceof Error ? cause.message : '开通账号失败'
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

function formatTime(value: string | null) {
  return value ? value.replace('T', ' ').slice(0, 16) : '—'
}
</script>

<template>
  <div class="@container mx-auto w-full max-w-[1008px] px-4 py-6 sm:px-7 sm:py-8">
    <header class="mb-6 flex flex-wrap items-center gap-x-4 gap-y-1.5 @2xl:mb-8">
      <h1 class="text-[22px] font-bold tracking-tight">工作区账号</h1>
      <p v-if="workspaceName" class="flex min-w-0 items-center gap-1.5 text-[13px] text-muted @sm:border-l @sm:border-line @sm:pl-4">
        <AppIcon name="building" size="4" /><span class="truncate">{{ workspaceName }}</span>
      </p>
    </header>

    <p v-if="checking" class="text-sm text-muted">正在加载工作区…</p>
    <p v-else-if="!authorized" class="text-sm text-muted">请使用工作区主号管理成员账号。</p>

    <template v-else>
      <section class="panel overflow-hidden border border-line bg-white" aria-labelledby="employee-heading">
        <div class="flex flex-wrap items-center gap-3 p-4 @2xl:px-5">
          <h2 id="employee-heading" class="mr-auto flex items-center gap-2 font-semibold">
            员工列表
            <span class="pill bg-accent-tint px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-ink" title="员工总数">{{ employees.length }}</span>
          </h2>
          <label v-if="employees.length" class="relative order-last w-full @lg:order-none @lg:w-52">
            <AppIcon name="search" size="4" class="pointer-events-none absolute top-2.5 left-3 text-muted" />
            <input v-model="search" type="search" aria-label="搜索账号或用户名" placeholder="搜索账号或用户名" autocomplete="off"
              class="control h-9 w-full border border-line pr-3 pl-9 text-[13px] placeholder:text-muted hover:border-accent-line focus-visible:outline-offset-0">
          </label>
          <button v-if="!isFactory && workspaceId" type="button" class="control flex h-9 items-center justify-center gap-1.5 bg-accent px-3.5 text-[13px] font-medium text-white hover:bg-accent-ink disabled:opacity-60"
            :disabled="loading" @click="createOpen = true">
            <AppIcon name="plus" size="4" />开通员工账号
          </button>
        </div>
        <p v-if="error" role="alert" class="px-5 pb-3 text-sm text-red-700">
          {{ error }} <button class="ml-2 text-accent-ink underline" :disabled="loading" @click="loadAll">重新加载</button>
        </p>
        <p v-if="notice" role="status" class="flex items-center gap-1.5 px-5 pb-3 text-sm text-green"><AppIcon name="checkCircle" size="4" />{{ notice }}</p>

        <table aria-label="员工账号" :aria-busy="loading" class="employees w-full table-fixed text-left text-sm" :class="{ factory: isFactory }">
          <thead class="border-y border-line bg-[#f9f8fb] text-xs text-muted">
            <tr>
              <th scope="col" class="pl-5">用户名</th>
              <th scope="col" class="w-[18%]">账号</th>
              <th scope="col" class="w-[12%]">状态</th>
              <th v-if="isFactory" scope="col" class="w-[13%]">商品录入与编辑</th>
              <th scope="col" class="w-[19%]">创建时间</th>
              <th scope="col" class="w-44 pr-5 text-right">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line" :inert="loading">
            <tr v-for="user in matches" :key="user.userId" class="employee transition-colors hover:bg-[#fbfafd]">
              <td class="employee-name pl-5">
                <div class="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" class="avatar pill grid size-9 shrink-0 place-items-center bg-accent-tint font-semibold text-accent-ink">
                    {{ user.username.charAt(0).toUpperCase() }}
                  </span>
                  <span class="break-all font-medium">{{ user.displayName }}</span>
                </div>
              </td>
              <td class="employee-id break-all text-[13px] text-muted">{{ user.username }}</td>
              <td class="employee-state">
                <span class="pill inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium"
                  :class="user.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-bg text-muted'">
                  <span class="pill size-1.5" :class="user.status === 'active' ? 'bg-emerald-600' : 'bg-muted'" />
                  {{ user.status === 'active' ? '在用' : '已停用' }}
                </span>
              </td>
              <td v-if="isFactory" class="employee-entry">
                <span class="mobile-label">商品录入与编辑</span>
                <button type="button" role="switch" :aria-label="`${user.displayName} 的商品录入权限`"
                  :aria-checked="Boolean(user.productEntryEnabled)" :disabled="Boolean(entrySaving)"
                  class="control border border-line px-2.5 py-1.5 text-xs hover:border-accent-line disabled:opacity-50 aria-checked:bg-accent-tint aria-checked:text-accent-ink"
                  @click="toggleProductEntry(user)">
                  {{ entrySaving === user.userId ? '保存中' : user.productEntryEnabled ? '已授权' : '未授权' }}
                </button>
              </td>
              <td class="employee-date text-[13px] tabular-nums text-muted"><span class="mobile-label">创建时间</span>{{ formatTime(user.createdAt) }}</td>
              <td class="employee-actions pr-3">
                <AccountActions :user="user" scope="workspace" can-delete @changed="refreshEmployees" />
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="!matches.length && !error" class="flex flex-col items-center gap-2 px-4 py-9 text-sm text-muted">
          <AppIcon :name="employees.length ? 'search' : 'user'" size="6" class="text-accent" />
          <span>{{ loading ? '加载中…' : employees.length ? '没有匹配的员工' : '暂无员工账号' }}</span>
          <button v-if="employees.length" type="button" class="text-xs text-accent-ink hover:underline" @click="search = ''">清空搜索</button>
        </div>
      </section>

      <h2 class="mt-7 mb-3 font-semibold">工作区设置</h2>
      <div class="panel @container divide-y divide-line border border-line bg-white px-4 @2xl:px-5">
        <WorkspaceSettingRow aria-label="公共库开关" label="公共库" icon="cube" summary="切换后对全员立即生效"
          help="仅主号可设置。开启后，全员可在商品库和排版选品中查看公共商品，其他厂家的价格仍不可见。关闭后仅显示本厂商品。">
          <div v-if="sharedCatalogEnabled != null" class="flex flex-col items-end gap-1">
            <button type="button" role="switch" aria-label="公共库" :aria-checked="sharedCatalogEnabled"
              :disabled="catalogSaving || loading" class="group flex min-h-9 items-center gap-2.5 text-xs font-medium disabled:opacity-60"
              :class="sharedCatalogEnabled ? 'text-accent-ink' : 'text-muted'" @click="toggleSharedCatalog">
              {{ catalogSaving ? '保存中…' : sharedCatalogEnabled ? '已开启' : '已关闭' }}
              <span class="catalog-track flex h-6 w-11 items-center px-[3px] transition-colors"
                :class="sharedCatalogEnabled ? 'bg-accent group-hover:bg-accent-ink' : 'bg-muted'">
                <span class="catalog-thumb size-[18px] bg-white motion-safe:transition-transform" :class="{ 'translate-x-5': sharedCatalogEnabled }" />
              </span>
            </button>
            <p v-if="catalogError" role="alert" class="text-xs text-red-700">{{ catalogError }}</p>
          </div>
          <button v-else type="button" class="text-xs text-accent-ink hover:underline" :disabled="!catalogError" @click="loadCatalog">
            {{ catalogError ? '重新加载公共库' : '加载中…' }}
          </button>
        </WorkspaceSettingRow>

        <WorkspaceSettingRow v-if="authEnabled && workspaceId && !isFactory && currentUser?.role === 'DEALER'"
          aria-label="经销区系数" label="经销区系数" icon="settings" summary="乘法填倍数，除法填毛利率"
          help="乘法按出厂价 × 系数，除法按出厂价 ÷（1 − 毛利率）。调整下限保留项目设置，按两者较高值计价。切换方式后所有项目跟随本区。已确认报价不变。">
          <PricingCoefficientPanel :key="`pricing:${currentUser.userId}:${workspaceId}`" scope="workspace" :target-id="workspaceId" embedded />
        </WorkspaceSettingRow>
      </div>

      <WorkspaceAccountDialog v-if="createOpen" title="开通员工账号" submit-label="开通" :busy="creating" :error="createError"
        @close="closeCreate" @submit="createUser">
        <label>账号
          <input v-model="newUsername" required autofocus minlength="2" maxlength="32" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="用于登录，2–32 位字母、数字或 _ . -">
        </label>
        <label>用户名
          <input v-model="newDisplayName" required maxlength="64" autocomplete="off" placeholder="请输入员工姓名">
        </label>
        <label>初始密码
          <input v-model="newPassword" type="password" required minlength="6" autocomplete="new-password" placeholder="至少 6 位">
        </label>
      </WorkspaceAccountDialog>
    </template>
  </div>
</template>

<style scoped>
.panel { border-radius: 14px !important; }
.control { border-radius: 8px !important; }
.pill, .catalog-track, .catalog-thumb { border-radius: 999px !important; }
.employees th { height: 40px; font-weight: 500; }
.employees td { padding-block: 15px; }
.employee-name, .employee-id { padding-right: 12px; }
.employee:nth-child(even) .avatar { background: #e8f2fc; color: #365f93; }
.employee:nth-child(3n) .avatar { background: #e1f4ef; color: #22634e; }
.mobile-label { display: none; }

/* 按可拖动侧栏以外的实际宽度切换为竖排。 */
@container (min-width: 701px) and (max-width: 880px) {
  .factory .avatar { display: none; }
}
@container (max-width: 700px) {
  .employees thead { display: none; }
  .employees, .employees tbody { display: block; }
  .employee {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px 12px;
    padding: 14px 16px 8px;
  }
  .employees tbody { border-top: 1px solid var(--color-line); }
  .employees td { padding: 0; }
  .employee-name { grid-column: 1; position: relative; padding-left: 48px !important; }
  .avatar { position: absolute; left: 0; top: 4px; }
  .employee-id { grid-column: 1; padding-left: 48px !important; }
  .employee-state { grid-column: 2; grid-row: 1 / 3; justify-self: end; }
  .employee-entry, .employee-date, .employee-actions { grid-column: 1 / -1; }
  .employee-entry, .employee-date { display: flex; align-items: center; justify-content: space-between; margin-block: 4px; font-size: 12px; }
  .mobile-label { display: inline; color: var(--color-muted); }
  .employee-actions { margin-right: -8px; }
}
@container (min-width: 420px) and (max-width: 700px) {
  .employee-date { grid-column: 1; justify-content: start; gap: 8px; padding-left: 48px !important; }
  .employee-actions { grid-column: 2; }
}
</style>
