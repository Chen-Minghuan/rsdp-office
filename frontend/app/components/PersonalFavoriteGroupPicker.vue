<script setup lang="ts">
import type { FavoriteFolder } from '~/types/favorites'

const emit = defineEmits<{
  select: [folderId: string]
}>()
const props = withDefaults(defineProps<{ busy?: boolean, mode?: 'personal' | 'project' }>(), { busy: false, mode: 'personal' })
const api = useOfficeApi()
const workspace = useWorkspaceStore()
const { sessionGeneration } = useAuth()
const visible = ref(false)
const loading = ref(false)
const error = ref('')
const folders = ref<FavoriteFolder[]>([])
const panel = ref<HTMLElement | null>(null)
const position = ref({ left: 8, top: 8 })
const pickerStyle = computed(() => ({ left: `${position.value.left}px`, top: `${position.value.top}px` }))
const title = computed(() => props.mode === 'project' ? '加入到项目收藏' : '加入到个人收藏')
const pickerTestId = computed(() => props.mode === 'project' ? 'project-favorite-picker' : 'personal-group-picker')
const optionTestId = computed(() => props.mode === 'project' ? 'project-favorite-option' : 'personal-group-option')
let anchor: HTMLElement | null = null
let request = 0

async function open(source: HTMLElement) {
  anchor = source
  error.value = ''
  positionFor(source)
  visible.value = true
  await load()
  await nextTick()
  positionFor(source)
  panel.value?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
}

async function load() {
  const current = ++request
  const generation = sessionGeneration.value
  loading.value = true
  error.value = ''
  try {
    const rows = props.mode === 'project'
      ? workspace.projects.filter(project => !project.auditView).map(project => ({
        folderId: project.projectId, name: project.projectName, itemCount: 0, defaultFolder: false, selected: false,
      }))
      : await api.loadFavoriteFolders()
    if (current === request && generation === sessionGeneration.value) folders.value = rows
  } catch (cause) {
    if (current === request && generation === sessionGeneration.value) {
      error.value = cause instanceof Error ? cause.message : (props.mode === 'project' ? '项目读取失败' : '分组读取失败')
    }
  } finally {
    if (current === request) loading.value = false
  }
}

function positionFor(source: HTMLElement) {
  const rect = source.getBoundingClientRect()
  const width = 224
  const height = Math.min(320, panel.value?.offsetHeight || 280)
  position.value = {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - height - 8)),
  }
}

function close(restoreFocus = false) {
  if (!visible.value) return
  visible.value = false
  request++
  if (restoreFocus && anchor?.isConnected) anchor.focus()
}

function onDocumentPointerDown(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Node) || panel.value?.contains(target) || anchor?.contains(target)) return
  close()
}

function onKeydown(event: KeyboardEvent) {
  if (!visible.value || event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  close(true)
}

watch(sessionGeneration, () => close())
const updatePosition = () => {
  if (visible.value && anchor?.isConnected) positionFor(anchor)
  else close()
}
onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', updatePosition)
  window.addEventListener('scroll', updatePosition, true)
})
onBeforeUnmount(() => {
  request++
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', updatePosition)
  window.removeEventListener('scroll', updatePosition, true)
})
defineExpose({ open, close })
</script>

<template>
  <Teleport to="body">
    <section v-if="visible" ref="panel" class="personal-group-picker" :style="pickerStyle"
      :data-testid="pickerTestId" role="dialog" :aria-label="title">
      <h2>{{ title }}</h2>
      <p v-if="loading" role="status">{{ mode === 'project' ? '正在读取项目…' : '正在读取分组…' }}</p>
      <p v-else-if="error" class="picker-error" role="alert">{{ error }} <button type="button" @click="load">重试</button></p>
      <div v-else class="picker-groups">
        <button v-for="folder in folders" :key="folder.folderId" type="button" :disabled="busy"
          :data-folder-id="folder.folderId" :data-testid="optionTestId" @click="emit('select', folder.folderId)">
          <span>{{ folder.name }}</span><small v-if="mode === 'personal'">{{ folder.itemCount }} 项</small>
        </button>
        <p v-if="!folders.length">{{ mode === 'project' ? '暂无可收藏的项目，请先创建或加入项目。' : '请先在收藏夹中新建分组。' }}</p>
      </div>
      <p v-if="busy" class="picker-busy" role="status">正在加入…</p>
    </section>
  </Teleport>
</template>

<style scoped>
.personal-group-picker { position: fixed; z-index: 1000; width: 224px; max-height: 320px; overflow-y: auto; border: 1px solid #e8e8ed; border-radius: 10px; background: #fff; padding: 10px; color: #1d1d1f; box-shadow: 0 12px 30px rgb(29 29 31 / 18%); }
.personal-group-picker h2 { margin-bottom: 8px; font-size: 12px; font-weight: 600; }
.personal-group-picker p { padding: 8px 4px; color: #86868b; font-size: 11px; line-height: 1.5; }
.picker-groups { display: grid; gap: 3px; }
.picker-groups button { display: flex; min-width: 0; align-items: center; justify-content: space-between; gap: 8px; border: 0; border-radius: 6px; background: none; padding: 9px 8px; color: #1d1d1f; text-align: left; }
.picker-groups button:hover, .picker-groups button:focus-visible { background: #f7f2fc; color: #7b3fbf; }
.picker-groups button span { overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.picker-groups button small { flex: none; color: #86868b; font-size: 10px; }
.picker-error { color: #9c3627 !important; }
.picker-error button { border: 0; background: none; padding: 0; text-decoration: underline; }
.personal-group-picker .picker-busy { padding-bottom: 0; color: #7b3fbf; }
</style>
