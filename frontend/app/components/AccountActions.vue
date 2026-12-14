<script setup lang="ts">
const props = defineProps<{
  user: { userId: string; username: string; status: string }
  scope: 'admin' | 'workspace'
  canDelete?: boolean
}>()
const emit = defineEmits<{ changed: [] }>()
const api = useOfficeApi()
const action = ref<'reset' | 'delete' | null>(null)
const newPassword = ref('')
const busy = ref(false)
const error = ref('')

function select(next: typeof action.value) {
  action.value = next
  newPassword.value = ''
  error.value = ''
}

async function save(operation: 'status' | 'reset' | 'delete') {
  if (busy.value) return
  const id = props.user.userId
  const admin = props.scope === 'admin'
  busy.value = true
  error.value = ''
  try {
    if (operation === 'status') {
      const status = props.user.status === 'active' ? 'disabled' : 'active'
      await (admin ? api.updateAdminUserStatus : api.updateWorkspaceUserStatus)(id, status)
    } else if (operation === 'reset') {
      await (admin ? api.resetAdminUserPassword : api.resetWorkspaceUserPassword)(id, newPassword.value)
    } else {
      await (admin ? api.deleteAdminUser : api.deleteWorkspaceUser)(id)
    }
    select(null)
    emit('changed')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '账号操作失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="text-xs">
    <WorkspaceAccountDialog v-if="scope === 'workspace' && action"
      :title="action === 'reset' ? '重置密码' : '删除员工账号'" :destructive="action === 'delete'"
      :submit-label="action === 'reset' ? '确认重置' : '确认删除'" :busy="busy" :error="error"
      @close="select(null)" @submit="action && save(action)">
      <p class="break-all text-muted">账号　<strong class="font-medium text-ink">{{ user.username }}</strong></p>
      <label v-if="action === 'reset'">新密码
        <input v-model="newPassword" type="password" minlength="6" required autofocus autocomplete="new-password"
          placeholder="至少 6 位" :aria-label="`重置 ${user.username} 的密码`">
      </label>
      <p v-else>删除后无法恢复，确定删除此员工账号吗？</p>
    </WorkspaceAccountDialog>
    <form v-if="scope === 'admin' && action === 'reset'" class="flex flex-wrap items-center gap-2" @submit.prevent="save('reset')">
      <input v-model="newPassword" type="password" minlength="6" required autocomplete="new-password" placeholder="新密码（至少 6 位）"
        :aria-label="`重置 ${user.username} 的密码`" :disabled="busy" class="w-36 border border-line px-2 py-1">
      <button class="text-bronze-dark" :disabled="busy">确认重置</button>
      <button type="button" class="text-muted" :disabled="busy" @click="select(null)">取消</button>
    </form>
    <div v-else-if="scope === 'admin' && action === 'delete'" class="flex flex-wrap items-center gap-2">
      <span class="text-red-700">删除后不可恢复，确认？</span>
      <button class="text-red-700" :disabled="busy" @click="save('delete')">确认删除</button>
      <button class="text-muted" :disabled="busy" @click="select(null)">取消</button>
    </div>
    <div v-else class="flex items-center" :class="scope === 'workspace' ? 'employee-actions justify-end' : 'flex-wrap gap-3'">
      <button class="text-bronze-dark" :disabled="busy" @click="save('status')">{{ user.status === 'active' ? '停用' : '启用' }}</button>
      <button class="text-bronze-dark" :disabled="busy" @click="select('reset')">重置密码</button>
      <button v-if="canDelete && scope === 'workspace'" aria-label="删除" title="删除员工账号" class="text-muted hover:bg-red-50 hover:text-red-700" :disabled="busy" @click="select('delete')">
        <AppIcon name="trash" size="4" />
      </button>
      <button v-else-if="canDelete" class="text-red-700" :disabled="busy" @click="select('delete')">删除</button>
    </div>
    <p v-if="error && (scope === 'admin' || !action)" role="alert" class="mt-1 text-red-700">{{ error }}</p>
  </div>
</template>

<style scoped>
.employee-actions button {
  display: grid;
  place-items: center;
  min-height: 2.1rem;
  padding-inline: 0.55rem;
  border-radius: 7px !important;
  font-size: 0.8125rem;
  white-space: nowrap;
}
.employee-actions button.text-bronze-dark:hover { background: var(--color-accent-tint); }
</style>
