<script setup lang="ts">
import type { ZoneObject } from '~/types/office'
import type { ProjectBudget, ProjectReferenceImage, WorkspaceProject } from '~/types/workspace'
import projectReferenceCover from '~/assets/project-reference-cover.png'
import floorPlanPlaceholder from '~/assets/floor-plan-placeholder.svg'
import { drawingMatchesPlan } from '~/utils/drawingContext'
import { sameOriginAssetUrl } from '~/utils/apiBase'
import { projectOverviewRoute } from '~/utils/projectBenchRoutes'
import { authEnabled } from '~/composables/useAuth'
import { projectPermissionsFor } from '~/utils/projectPermissions'
import { ringProblem, zoneMeasurements } from '~/utils/spatial/review'

const props = defineProps<{ project: WorkspaceProject; floorId: string }>()
const store = useOfficeStore()
const router = useRouter()
const loadedBudget = ref<ProjectBudget>()
const { storageScope, user } = useAuth()
const budgetApi = useWorkspaceApi()
const workspace = useWorkspaceStore()
const referenceSaveError = ref('')

/** 仅具有项目 EDIT 权限的成员可上传/删除楼层参考图，只读成员不显示编辑入口。 */
const canEditProject = computed(() => !props.project.auditView && (!authEnabled || user.value?.role === 'DEALER'
  || projectPermissionsFor(props.project, user.value?.userId).includes('EDIT')))
const upload = useFloorDrawingUpload({
  canEdit: canEditProject,
  auditView: computed(() => props.project.auditView === true),
  autoRecognize: true,
  autoApplyRecognition: true,
})
/** 当前楼层已有图纸，或识别成功后，上传按钮改为展示正在使用的图纸名称。 */
const currentDrawingName = computed(() => upload.currentFile?.name
  || (upload.recognitionResult && !upload.hasRunningResult && upload.recognitionResult.status !== 'failed'
    ? upload.recognitionResult.sourceName || '' : ''))

/** 楼层级参考图：按当前项目与楼层区分，整体替换保存，成功后回写工作区缓存。 */
const floorReferences = computed(() => props.project.floors.find(floor => floor.floorId === props.floorId)?.referenceImages ?? [])

/** 各楼层保存请求的单调序号：同一楼层连续保存时仅最后一次响应生效，避免乱序覆盖。 */
const referenceSaveSeq = new Map<string, number>()

/** 保存中的楼层 key：上一次保存返回前禁用编辑入口，保证同一楼层的保存按顺序到达后端。 */
const referenceSavingKeys = reactive(new Set<string>())
const referenceSaving = computed(() => referenceSavingKeys.has(`${props.project.projectId}/${props.floorId}`))

async function saveFloorReferences(images: ProjectReferenceImage[]) {
  if (!canEditProject.value) return
  // 请求前固定 ID：响应可能到达时已切换楼层，结果仍属于发起时的项目与楼层。
  const projectId = props.project.projectId
  const floorId = props.floorId
  const key = `${projectId}/${floorId}`
  // 串行保存：上一次保存未返回前不再发新请求，避免旧请求晚到覆盖服务器新列表。
  if (referenceSavingKeys.has(key)) return
  const seq = (referenceSaveSeq.get(key) ?? 0) + 1
  referenceSaveSeq.set(key, seq)
  referenceSaveError.value = ''
  referenceSavingKeys.add(key)
  try {
    const floor = await budgetApi.updateFloorReferences(projectId, floorId, images)
    if (referenceSaveSeq.get(key) !== seq) return
    const target = workspace.projects
      .find(project => project.projectId === projectId)?.floors
      .find(item => item.floorId === floorId)
    if (target) target.referenceImages = floor.referenceImages
  } catch (cause) {
    if (referenceSaveSeq.get(key) !== seq || props.floorId !== floorId) return
    referenceSaveError.value = cause instanceof Error ? cause.message : '楼层参考图保存失败'
  } finally {
    referenceSavingKeys.delete(key)
  }
}

watch([() => props.project.projectId, storageScope], async ([projectId], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  loadedBudget.value = undefined
  if (props.project.budgetTotal != null) return
  try {
    const totals = await budgetApi.listProjectBudgets()
    if (active) loadedBudget.value = totals?.[projectId]
  } catch { /* The budget is optional in the project overview. */ }
}, { immediate: true })

const floors = computed(() => [...props.project.floors].sort((a, b) => a.sortOrder - b.sortOrder))

const showProposalDate = ref(false)
const proposalTargetDate = ref('')
const proposalDateStorageKey = (projectId: string) => `rsdp-office:proposal-target-date:${projectId}`

watch(() => props.project.projectId, (projectId) => {
  const stored = localStorage.getItem(proposalDateStorageKey(projectId)) ?? ''
  proposalTargetDate.value = /^\d{4}-\d{2}-\d{2}$/.test(stored) ? stored : ''
}, { immediate: true })

function onProposalDateSave(date: string) {
  proposalTargetDate.value = date
  if (date) localStorage.setItem(proposalDateStorageKey(props.project.projectId), date)
  else localStorage.removeItem(proposalDateStorageKey(props.project.projectId))
  showProposalDate.value = false
}

const todayStamp = ref(new Date().toDateString())
function refreshToday() { todayStamp.value = new Date().toDateString() }
let todayTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  todayTimer = setInterval(refreshToday, 60_000)
  document.addEventListener('visibilitychange', refreshToday)
})
onBeforeUnmount(() => {
  clearInterval(todayTimer)
  document.removeEventListener('visibilitychange', refreshToday)
})

const proposalDays = computed(() => {
  todayStamp.value // 跨日后触发重新计算
  if (!proposalTargetDate.value) return null
  const target = new Date(`${proposalTargetDate.value}T00:00:00`)
  if (Number.isNaN(target.getTime())) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.max(0, Math.round((target.getTime() - today.getTime()) / 86400000))
})

const memberName = (member: { displayName: string; username: string } | null) => member ? member.displayName || member.username : ''
const teamText = computed(() => {
  const leader = memberName(props.project.leader)
  const collaborators = props.project.collaborators.map(memberName).filter(Boolean)
  if (leader && collaborators.length) return `${leader} | ${collaborators.join('；')}`
  return leader || collaborators.join('；') || '暂无团队成员'
})
const budget = computed(() => {
  const { budgetTotal, budgetStatus } = loadedBudget.value ?? props.project
  if (budgetTotal == null || budgetStatus === 'UNAVAILABLE') return '—'
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', minimumFractionDigits: 0 }).format(budgetTotal)
})
const drawing = computed(() => store.files[0])
const drawingStatus = computed(() => {
  if (drawing.value?.mock) return '演示图纸'
  if (store.floorPlan?.status === 'failed' && drawingMatchesPlan(drawing.value, store.floorPlan)) return '识别失败'
  if (drawingMatchesPlan(drawing.value, store.floorPlan) && store.zones.length) return '空间已导入'
  return drawing.value?.analysisId ? '已提交识别' : '待识别'
})

/** 当前楼层识别结果的预览图；仅在与图纸匹配时作为卡片图片使用。 */
const floorPlanPreview = computed(() => sameOriginAssetUrl(
  store.floorPlan?.previewUrl || store.floorPlan?.referenceImageUrl || store.floorPlan?.imageUrl || '',
))

/** 图纸卡片：仅展示当前楼层的第一张图纸，以图片呈现，无预览时使用占位图。 */
const drawingCards = computed(() => {
  const file = drawing.value
  if (!file) return [{ key: 'placeholder', name: '', image: floorPlanPlaceholder, status: '' }]
  const matchesPlan = drawingMatchesPlan(file, store.floorPlan)
  return [{
    key: file.drawingId || file.name,
    name: file.name,
    image: matchesPlan && floorPlanPreview.value ? floorPlanPreview.value : floorPlanPlaceholder,
    status: matchesPlan ? drawingStatus.value : '待识别',
  }]
})

/** 点击图纸卡片后的放大预览。 */
const previewImage = ref<{ src: string; alt: string } | null>(null)

const zoneRows = computed(() => {
  const mismatches = new Map(store.proposalFurnitureCartMismatches.map(item => [item.zoneId, item]))
  return store.zones.map(zone => {
    const modules = store.furnitureForZone(zone.id)
    const missing = mismatches.get(zone.id)?.missing.reduce((total, item) => total + item.quantity, 0) ?? 0
    const area = zone.polygon && !ringProblem(zone.polygon) ? zoneMeasurements(zone).area : null
    return {
      id: zone.id,
      name: zone.name,
      demo: zone.evidenceKind === 'DEMO',
      area: area === null ? (zone.reviewUnit === 'mm' ? '待修正' : '待校准') : `${area.toFixed(1)} m²`,
      selectedCount: modules.length - missing,
      moduleCount: modules.length,
      review: zone.reviewConfirmation?.status,
      layoutConfirmed: store.layoutConfirmedForZone(zone.id),
    }
  })
})

function roomRoute(zoneId: string) {
  return {
    path: '/canvas',
    query: { floorId: props.floorId, zoneId, ...(!store.layoutEntryBlocker ? { mode: 'design', view: 'products' } : {}) },
  }
}

function openRoom(zoneId: string) {
  // 空间列表点击进入整层空间核对画布并选中目标空间；不携带 mode=design，避免只渲染当前空间。
  store.setActiveZone(zoneId)
  return router.push({ path: '/canvas', query: { floorId: props.floorId } })
}

const confirmingReviewId = ref<string | null>(null)
const spaceActionError = ref('')
const reviewActionBlocked = computed(() => !!confirmingReviewId.value)
watch([() => props.project.projectId, () => props.floorId, storageScope], () => {
  confirmingReviewId.value = null
  spaceActionError.value = ''
})

function renameRoom(zoneId: string, name: string) {
  if (!canEditProject.value) return
  const zone = store.zones.find(item => item.id === zoneId)
  if (!zone || !name || name === zone.name) return
  store.updateObject(zone.id, { name } as Partial<ZoneObject>)
}

function deleteRoom(zoneId: string) {
  if (!canEditProject.value) return
  store.deleteZone(zoneId)
}

async function confirmRoomReview(zone: ZoneObject) {
  if (!canEditProject.value || reviewActionBlocked.value) return
  const projectId = props.project.projectId
  const floorId = props.floorId
  spaceActionError.value = ''
  confirmingReviewId.value = zone.id
  try {
    const applied = await store.confirmSpaceReview(zone.id)
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    if (!applied) spaceActionError.value = '画布已有后续编辑，请重新复核'
  } catch (cause) {
    if (props.project.projectId !== projectId || props.floorId !== floorId) return
    spaceActionError.value = cause instanceof Error ? cause.message : '复核确认失败，请稍后重试'
  } finally {
    if (props.project.projectId === projectId && props.floorId === floorId) confirmingReviewId.value = null
  }
}
</script>

<template>
  <div class="grid gap-5 text-neutral-900" data-testid="project-bench-overview">
    <section class="overview-hero grid items-stretch gap-4 border-y border-neutral-200 py-4" aria-label="项目概况">
      <figure class="m-0 min-w-0">
        <img :src="projectReferenceCover" alt="项目参考图" width="865" height="481" data-testid="project-overview-fixed-image"
          class="aspect-[865/481] w-full border border-neutral-200 object-cover">
      </figure>
      <div class="flex min-w-0 flex-col justify-between gap-3">
        <h2 class="wrap-break-word text-xl font-bold leading-tight xl:text-2xl">{{ project.projectName }}</h2>
        <p v-if="project.auditView" class="flex flex-wrap items-center gap-2 text-sm text-neutral-600">
          <span class="wrap-break-word">{{ project.workspaceName || '未归属工作区' }}</span>
          <span class="border border-bronze/40 px-1.5 py-px text-[11px] leading-4 text-bronze-dark">只读查看</span>
        </p>
        <p class="text-sm text-neutral-600">{{ floors.length }} 个楼层</p>
      </div>
      <div class="min-w-0">
        <p class="wrap-break-word text-[clamp(1.65rem,3.4vw,3.75rem)] font-bold leading-none tracking-tight tabular-nums" data-testid="project-reference-budget">{{ budget }}</p>
        <p class="mt-2 text-sm font-medium">商品参考金额</p>
        <p v-if="(loadedBudget ?? project).budgetStatus === 'PENDING_PRICING'" class="mt-1 text-xs text-amber-800">部分商品待补价</p>
        <p v-else-if="budget === '—'" class="mt-1 text-xs text-neutral-600">暂无可用价格</p>
      </div>
      <div class="min-w-0 text-sm">
        <p class="flex items-end gap-2">
          <span class="grid text-xs leading-tight text-neutral-600"><span>距离</span><span>汇报提案</span></span>
          <span class="text-[clamp(1.65rem,3vw,3rem)] font-bold leading-none tracking-tight tabular-nums" data-testid="proposal-countdown">{{ proposalDays ?? '—' }}</span>
          <span v-if="proposalDays !== null" class="font-semibold">天</span>
          <button v-if="!project.auditView" type="button" aria-label="设置汇报提案日期" class="ml-auto rounded-lg p-2 text-neutral-600 hover:bg-accent-tint"
            @click="showProposalDate = true"><AppIcon name="settings" /></button>
        </p>
        <p v-if="proposalDays === null && !project.auditView" class="mt-1 text-xs text-neutral-600">点击右侧按钮设置提案日期</p>
        <h3 class="mb-2 mt-3 font-semibold">项目团队</h3>
        <p class="wrap-break-word text-xs text-neutral-600" data-testid="project-team">{{ teamText }}</p>
      </div>
    </section>

    <section aria-labelledby="planning-heading">
      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-neutral-300 pb-3">
        <h2 id="planning-heading" class="text-xl font-semibold">空间规划</h2>
        <nav class="flex max-w-full flex-wrap gap-2" aria-label="项目总览楼层">
          <NuxtLink v-for="floor in floors" :key="floor.floorId" :to="projectOverviewRoute(floor.floorId)"
            :aria-current="floor.floorId === floorId ? 'page' : undefined"
            class="floor-link px-3 py-1.5 text-sm font-semibold"
          >{{ floor.floorName }}</NuxtLink>
        </nav>
      </div>

      <div class="min-w-0 pt-4">
        <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div class="min-w-0 space-y-5">
          <section class="grid gap-5 md:grid-cols-[13rem_minmax(0,1fr)]" aria-label="当前楼层图纸与楼层参考图">
            <div class="min-w-0">
              <h3 class="mb-2 text-sm font-semibold">当前楼层图纸</h3>
              <ul class="media-strip flex min-w-0 gap-3 overflow-x-auto pb-1" data-testid="project-overview-drawing">
                <li v-for="card in drawingCards" :key="card.key" class="w-44 shrink-0 border border-neutral-200 bg-white">
                  <button v-if="card.name" type="button" class="block w-full cursor-zoom-in" :aria-label="`放大${card.name}`"
                    @click="previewImage = { src: card.image, alt: card.name }">
                    <img :src="card.image" :alt="card.name" loading="lazy"
                      class="aspect-[4/3] w-full bg-neutral-50 object-contain">
                  </button>
                  <img v-else :src="card.image" alt="尚未上传图纸" loading="lazy"
                    class="aspect-[4/3] w-full bg-neutral-50 object-contain">
                  <div v-if="card.name" class="px-2 py-1 text-xs leading-5">
                    <p class="truncate text-neutral-900">{{ card.name }}</p>
                    <p v-if="card.status" class="text-neutral-600">{{ card.status }}</p>
                  </div>
                  <p v-else class="px-2 py-1 text-xs leading-5 text-neutral-600">尚未上传图纸</p>
                </li>
              </ul>
            </div>
            <div class="min-w-0 border-neutral-400 text-sm md:border-l-2 md:pl-5">
              <ProjectReferenceImagesEditor :images="floorReferences" heading="楼层参考图" list-mode="cards"
                :disabled="!canEditProject || referenceSaving" data-testid="floor-reference-editor" @update:images="saveFloorReferences" />
              <p v-if="referenceSaving" class="mt-1 text-xs text-neutral-600">正在保存…</p>
              <p v-if="referenceSaveError" role="alert" class="mt-1 text-xs text-red-700">{{ referenceSaveError }}</p>
            </div>
          </section>
          <div v-if="zoneRows.length" class="overflow-x-auto">
            <table class="w-full min-w-[29rem] border-collapse text-left text-sm" aria-label="当前楼层房间进度">
              <thead class="text-neutral-600">
                <tr>
                  <th scope="col">房间名称</th><th scope="col">面积</th><th scope="col">已选品</th><th scope="col">排版</th><th scope="col">空间复核</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="zone in zoneRows" :key="zone.id" class="border-t border-neutral-200">
                  <th scope="row">
                    <NuxtLink :to="roomRoute(zone.id)" class="font-semibold text-accent-ink hover:underline">{{ zone.name }}</NuxtLink>
                    <span v-if="zone.demo" class="ml-1 text-xs font-normal text-neutral-600">演示</span>
                  </th>
                  <td>{{ zone.area }}</td>
                  <td>{{ zone.selectedCount }} / {{ zone.moduleCount }} 件</td>
                  <td>{{ zone.layoutConfirmed ? '已确认' : zone.moduleCount ? '待确认' : '待排版' }}</td>
                  <td>{{ zone.review === 'CONFIRMED' ? '已复核' : zone.review === 'STALE' ? '复核失效' : '待复核' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="preview-message">当前楼层暂无空间。可上传图纸识别，或前往空间设计进行手绘。</p>
          </div>
          <aside class="min-w-0 self-stretch" aria-label="楼层图纸上传">
            <div class="rounded-2xl border border-line bg-white p-4">
              <FloorDrawingUploadPanel :upload="upload" :can-edit="canEditProject" :show-recognize-button="false" bar-only>
                <template #trigger="{ openFilePicker, busy, editable, recognizing, progressPercent, progressStage }">
                  <button type="button" aria-label="上传楼层图纸" data-testid="floor-drawing-upload-entry"
                    :disabled="!editable || busy"
                    class="drawing-upload-panel block w-full cursor-pointer overflow-hidden rounded-xl border border-neutral-300 bg-white text-center text-neutral-900 transition-colors active:border-[#693299] disabled:cursor-not-allowed disabled:opacity-60"
                    @click="openFilePicker">
                    <span v-if="recognizing" class="flex flex-col items-center px-4 pb-5 pt-5">
                      <span class="text-2xl font-bold leading-tight tracking-wide">正在识别</span>
                      <span class="mt-2 text-sm font-bold leading-5">
                        <span data-testid="overview-recognition-stage">{{ progressStage }}</span>
                        <span data-testid="overview-recognition-percent" class="ml-1 tabular-nums">{{ progressPercent }}%</span>
                      </span>
                    </span>
                    <span v-else-if="currentDrawingName" class="flex flex-col items-center px-4 pb-5 pt-5">
                      <span class="text-2xl font-bold leading-tight tracking-wide">当前图纸</span>
                      <span :title="currentDrawingName" data-testid="overview-current-drawing-name"
                        class="mx-auto mt-2 block w-full max-w-[12rem] truncate text-sm font-bold leading-5">{{ currentDrawingName }}</span>
                    </span>
                    <span v-else class="flex flex-col items-center px-4 pb-5 pt-5">
                      <span class="text-2xl font-bold leading-tight tracking-wide">平面图</span>
                      <span class="mt-2 text-sm font-bold leading-5">点击或拖放以更换图纸</span>
                      <span class="text-xs leading-5">一次只能上传一张图纸（&lt;10mb）</span>
                      <span class="text-xs leading-5">支持PDF、PNG、JPG、DWG、DXF</span>
                    </span>
                  </button>
                </template>
              </FloorDrawingUploadPanel>
              <OfficeCanvasReviewRoomList
                class="mt-3 border-t border-line pt-1"
                :zones="store.zones"
                :readonly="!canEditProject"
                :confirming-review-id="confirmingReviewId"
                :review-action-blocked="reviewActionBlocked"
                @select="openRoom"
                @rename="renameRoom"
                @delete="deleteRoom"
                @confirm="confirmRoomReview"
              />
              <p v-if="spaceActionError" role="alert" class="mt-1 text-xs text-red-700">{{ spaceActionError }}</p>
            </div>
          </aside>
        </div>
      </div>
    </section>
    <ProposalTargetDateDialog v-if="showProposalDate" :date="proposalTargetDate"
      @save="onProposalDateSave" @close="showProposalDate = false" />
    <ImageLightbox v-if="previewImage" :src="previewImage.src" :alt="previewImage.alt"
      @close="previewImage = null" />
  </div>
</template>

<style scoped>
.overview-hero { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.floor-link:hover { background: var(--color-accent-tint); color: var(--color-accent-ink); }
.floor-link[aria-current='page'] { background: var(--color-accent); color: white; }
.preview-message { background: #f5f5f5; color: #525252; padding: 1.1rem; font-size: 0.875rem; }
th, td { padding: 0.65rem 0.5rem; }
.media-strip { scrollbar-width: none; -ms-overflow-style: none; }
.media-strip::-webkit-scrollbar { display: none; width: 0; height: 0; }

@media (max-width: 520px) {
  table { min-width: 0; font-size: 0.75rem; }
  th, td { padding: 0.55rem 0.25rem; }
}

@media (min-width: 1120px) {
  .overview-hero { grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr) minmax(0, 1.25fr) minmax(0, 0.8fr); }
}
</style>
