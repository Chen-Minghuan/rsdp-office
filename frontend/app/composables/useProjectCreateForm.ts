import { authEnabled } from '~/composables/useAuth'
import type { AssignableUser, ProjectTeamAssignment } from '~/types/workspace'
import { parseFloorNames } from '~/utils/workspaceFloors'

/** 弹窗与列表侧栏共用项目创建规则。 */
export function useProjectCreateForm() {
  const workspace = useWorkspaceStore()
  const { me, user } = useAuth()
  const createsAsLeader = computed(() => authEnabled && user.value?.role === 'USER')
  const projectName = ref('')
  const customerRequirements = ref('')
  const floorNames = ref(['1F'])
  const floorInput = ref('')
  const initialAccount = authEnabled ? user.value : null
  const leader = ref<AssignableUser | null>(initialAccount
    ? { userId: initialAccount.userId, username: initialAccount.username, displayName: initialAccount.displayName }
    : null)
  const collaborators = ref<AssignableUser[]>([])
  const assignment = ref<ProjectTeamAssignment>()
  const submitting = ref(false)
  const error = ref('')

  onMounted(async () => {
    if (!authEnabled || initialAccount) return
    const account = await me()
    if (account && !leader.value) {
      leader.value = { userId: account.userId, username: account.username, displayName: account.displayName }
    }
  })

  function addFloors() {
    error.value = ''
    try {
      const parsed = parseFloorNames(floorInput.value)
      if (!parsed.length) return
      floorNames.value = [...new Set([...floorNames.value, ...parsed])]
      floorInput.value = ''
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '楼层格式不正确'
    }
  }

  function removeFloor(index: number) {
    if (floorNames.value.length > 1) floorNames.value.splice(index, 1)
  }

  async function submit() {
    if (submitting.value) return false
    error.value = ''
    const name = projectName.value.trim()
    const floors = floorNames.value.map(floor => floor.trim()).filter(Boolean)
    if (!name) { error.value = '请输入项目名称'; return false }
    if (!floors.length) { error.value = '请至少保留一个楼层'; return false }
    if (new Set(floors).size !== floors.length) { error.value = '楼层名称不能重复'; return false }
    if (createsAsLeader.value && leader.value?.userId !== user.value?.userId) {
      error.value = '项目负责人须由本人担任'
      return false
    }
    if (authEnabled && !leader.value) { error.value = '请选择项目负责人'; return false }
    if (leader.value && collaborators.value.some(user => user.userId === leader.value!.userId)) {
      error.value = '负责人不能同时是协作者'; return false
    }
    submitting.value = true
    try {
      await workspace.createProject({
        projectName: name,
        customerRequirements: customerRequirements.value.trim(),
        floors: floors.map((floorName, index) => ({ floorName, sortOrder: index + 1 })),
        leaderUserId: leader.value?.userId,
        ...assignment.value,
        collaboratorUserIds: collaborators.value.map(user => user.userId),
      })
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '项目创建失败，请稍后重试'
      return false
    } finally {
      submitting.value = false
    }
  }

  return {
    authEnabled,
    projectName,
    customerRequirements,
    floorNames,
    floorInput,
    leader,
    collaborators,
    createsAsLeader,
    assignment,
    submitting,
    error,
    addFloors,
    removeFloor,
    submit,
  }
}
