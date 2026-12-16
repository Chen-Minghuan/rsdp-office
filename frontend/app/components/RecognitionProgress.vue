<script setup lang="ts">
import type { FloorPlanProcessing } from '~/types/floorPlan'

const props = defineProps<{
  progress?: FloorPlanProcessing | null
  pending: boolean
  roomCount?: number | null
  source?: 'cad' | 'vision' | null
  barOnly?: boolean
}>()
const emit = defineEmits<{ 'progress-change': [value: { percent: number; stageLabel: string }] }>()

const DURATION_STORAGE_KEY = 'rsdp-office-recognition-duration-ms-v1'

const now = ref(Date.now())
const displayPercent = ref(2)
const highWaterPercent = ref(2)
const stageEnteredAt = ref(Date.now())
let lastStartedAt: string | undefined
let lastRecordedRunKey: string | null = null
let elapsedTicker: ReturnType<typeof setInterval> | undefined
let progressTicker: ReturnType<typeof setInterval> | undefined

const labels: Record<FloorPlanProcessing['stage'], string> = {
  QUEUED: '等待处理',
  PREPARING: '正在处理图片',
  RECOGNIZING: '正在识别空间',
  REFINING: '正在校正轮廓',
  SAVING: '正在保存结果',
  DONE: '识别完成',
  FAILED: '识别未完成',
}

function activeSourceKey(): 'cad' | 'vision' {
  return props.source === 'cad' ? 'cad' : 'vision'
}

function readMedianDurationMs(sourceKey: 'cad' | 'vision'): number {
  const defaults = sourceKey === 'cad' ? 10_000 : 65_000
  const minBound = sourceKey === 'cad' ? 3_000 : 20_000
  const maxBound = sourceKey === 'cad' ? 30_000 : 180_000
  if (typeof localStorage === 'undefined') return defaults
  try {
    const raw = JSON.parse(localStorage.getItem(DURATION_STORAGE_KEY) || '{}')
    const arr = Array.isArray(raw?.[sourceKey])
      ? raw[sourceKey].filter((v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= minBound && v <= maxBound)
      : []
    if (!arr.length) return defaults
    const sorted = [...arr].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  } catch {
    return defaults
  }
}

function recordDurationMs(sourceKey: 'cad' | 'vision', ms: number) {
  const minBound = sourceKey === 'cad' ? 3_000 : 20_000
  const maxBound = sourceKey === 'cad' ? 30_000 : 180_000
  if (!Number.isFinite(ms) || ms <= 1000 || typeof localStorage === 'undefined') return
  const clamped = Math.min(maxBound, Math.max(minBound, Math.round(ms)))
  try {
    const raw = JSON.parse(localStorage.getItem(DURATION_STORAGE_KEY) || '{}')
    const prev = Array.isArray(raw?.[sourceKey]) ? raw[sourceKey] : []
    const next = [...prev.slice(-4), clamped]
    localStorage.setItem(DURATION_STORAGE_KEY, JSON.stringify({ ...raw, [sourceKey]: next }))
  } catch {
    // ignore storage quota errors
  }
}

function getStageConfig() {
  const stage = props.progress?.stage
  const cacheHit = !!props.progress?.cacheHit
  const labelsRequestFinished = props.progress?.timingsMs?.labels != null
  const medianMs = readMedianDurationMs(activeSourceKey())
  const recognizingTauSec = Math.max(6, Math.min(90, (medianMs / 1000) * 0.65))

  switch (stage) {
    case 'PREPARING':
      return cacheHit ? { min: 15, cap: 15, tau: 1 } : { min: 5, cap: 15, tau: 5 }
    case 'RECOGNIZING':
      return labelsRequestFinished
        ? { min: 48, cap: 82, tau: recognizingTauSec * 0.7 }
        : { min: 15, cap: 82, tau: recognizingTauSec }
    case 'REFINING':
      return { min: 82, cap: 94, tau: 8 }
    case 'SAVING':
      return { min: 94, cap: 98, tau: 3 }
    case 'DONE':
      return { min: 100, cap: 100, tau: 0.5 }
    case 'FAILED':
      return { min: 12, cap: 12, tau: 1 }
    case 'QUEUED':
    default:
      return { min: 2, cap: 5, tau: 4 }
  }
}

function computeTargetPercent(): number {
  const stage = props.progress?.stage
  if (stage === 'DONE') return 100
  if (stage === 'FAILED') return Math.max(12, highWaterPercent.value)

  const { min, cap, tau } = getStageConfig()
  if (min >= cap) return Math.max(highWaterPercent.value, cap)

  const localStageSec = Math.max(0, (now.value - stageEnteredAt.value) / 1000)
  let stageElapsedSec = localStageSec

  if (stage === 'RECOGNIZING') {
    const totalElapsedMs = props.progress?.elapsedMs || 0
    const prepareMs = props.progress?.timingsMs?.prepare || 0
    const serverStageSec = Math.max(0, (totalElapsedMs - prepareMs) / 1000)
    stageElapsedSec = Math.max(localStageSec, serverStageSec)
  }

  const raw = min + (cap - min) * (1 - Math.exp(-stageElapsedSec / tau))
  const clamped = Math.min(cap, Math.max(min, raw))
  return Math.max(highWaterPercent.value, clamped)
}

watch(
  () => [props.progress?.stage, props.progress?.startedAt, props.progress?.cacheHit, props.progress?.timingsMs?.labels, props.pending] as const,
  ([stage, startedAt, , , pending], oldVal) => {
    const prevStage = oldVal?.[0]
    const prevPending = oldVal?.[4]
    const startingSubmission = !prevPending && pending && !stage
    const isNewRun = startingSubmission || (startedAt && lastStartedAt && startedAt !== lastStartedAt)
    if (startingSubmission || startedAt) lastStartedAt = startedAt

    if (isNewRun) {
      displayPercent.value = 2
      highWaterPercent.value = 2
      stageEnteredAt.value = Date.now()
    } else if (stage !== prevStage) {
      stageEnteredAt.value = Date.now()
    }

    if (stage === 'DONE') {
      const runKey = `${startedAt || 'run'}:${props.progress?.elapsedMs || 0}`
      if (lastRecordedRunKey !== runKey && (props.progress?.elapsedMs || 0) > 1000) {
        lastRecordedRunKey = runKey
        recordDurationMs(activeSourceKey(), props.progress!.elapsedMs!)
      }
      highWaterPercent.value = 100
      return
    }

    const nextTarget = computeTargetPercent()
    if (nextTarget > highWaterPercent.value) {
      highWaterPercent.value = nextTarget
    }
  },
  { immediate: true },
)

onMounted(() => {
  elapsedTicker = setInterval(() => {
    now.value = Date.now()
  }, 1000)
  progressTicker = setInterval(() => {
    now.value = Date.now()
    const stage = props.progress?.stage
    if (stage === 'FAILED') return
    if (stage !== 'DONE' && !props.pending) return

    const target = computeTargetPercent()
    if (target > highWaterPercent.value) {
      highWaterPercent.value = target
    }

    if (target === 100 && 100 - displayPercent.value < 1.5) {
      displayPercent.value = 100
      return
    }

    if (displayPercent.value < target) {
      const gap = target - displayPercent.value
      const step = target === 100 || gap > 8
        ? Math.max(2, gap * 0.35)
        : Math.max(0.15, gap * 0.25)
      displayPercent.value = Math.min(target, Number((displayPercent.value + step).toFixed(2)))
    }
  }, 100)
})

onBeforeUnmount(() => {
  clearInterval(elapsedTicker)
  clearInterval(progressTicker)
})

const roundedPercent = computed(() => {
  if (props.progress?.stage === 'DONE' && displayPercent.value >= 99.5) return 100
  return Math.round(displayPercent.value)
})

const elapsed = computed(() => {
  const value = props.progress
  if (!value) return null
  const started = value.startedAt ? Date.parse(value.startedAt) : NaN
  return props.pending && Number.isFinite(started)
    ? Math.max(value.elapsedMs || 0, now.value - started)
    : value.elapsedMs
})

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`

const activeNodeIndex = computed(() => {
  const stage = props.progress?.stage
  if (!stage || stage === 'QUEUED') return 0
  if (stage === 'PREPARING') return 1
  if (stage === 'RECOGNIZING' || stage === 'REFINING' || stage === 'SAVING') return 2
  if (stage === 'DONE') return 4
  return 1
})

const nodes = computed(() => {
  const idx = activeNodeIndex.value
  const failed = props.progress?.stage === 'FAILED'
  return ['上传', '解析', '识别', '就绪'].map((label, i) => ({
    label,
    done: !failed && (idx === 4 || i < idx),
    active: !failed && idx < 4 && i === idx,
    failed: failed && i === idx,
  }))
})

const statusLabel = computed(() => {
  return props.progress ? labels[props.progress.stage] : '正在上传并创建识别任务…'
})

const summaryText = computed(() => {
  const stage = props.progress?.stage
  if (stage === 'FAILED') return '本次识别未能完成，可重试识别或切换「手动画图 → 垫图描摹」。'
  if (stage === 'DONE') {
    return typeof props.roomCount === 'number' && props.roomCount > 0
      ? `已识别 ${props.roomCount} 个空间区域 · 点击右下角「进入空间设计」校准与微调`
      : '识别已完成 · 可进入空间设计继续微调轮廓'
  }
  if (props.progress?.cacheHit && (stage === 'PREPARING' || stage === 'RECOGNIZING')) return '已复用相同图纸标准底图，正在加速识别空间…'
  if (stage === 'RECOGNIZING') {
    return props.progress?.timingsMs?.labels != null
      ? '房名定位请求已结束，正在提取空间轮廓…'
      : '底图已就绪，正在识别空间轮廓（复杂图纸约需 1～2 分钟）…'
  }
  if (stage === 'REFINING') return '正在校正房间轮廓与边界细节…'
  if (stage === 'SAVING') return '空间轮廓已提取，正在保存识别结果…'
  return '正在准备标准底图，请稍候…'
})

const isFailed = computed(() => props.progress?.stage === 'FAILED')
const isDone = computed(() => props.progress?.stage === 'DONE')

watch([roundedPercent, statusLabel], ([percent, stageLabel]) => {
  emit('progress-change', { percent, stageLabel })
}, { immediate: true })
</script>

<template>
  <section v-if="barOnly" data-testid="recognition-progress" role="status" class="w-full">
    <div class="h-1.5 w-full overflow-hidden bg-accent-tint">
      <div
        class="h-full transition-all duration-150"
        :class="[
          isFailed ? 'bg-[#d14343]' : 'bg-accent',
          pending && !isDone && !isFailed ? 'animate-pulse' : '',
        ]"
        :style="{ width: `${roundedPercent}%` }"
      />
    </div>
  </section>
  <section
    v-else
    data-testid="recognition-progress"
    role="status"
    class="rounded-xl border border-line bg-[#faf9fc] p-3 space-y-2.5 text-xs"
  >
    <!-- 1. 状态与百分比行 -->
    <div class="flex items-center justify-between gap-2">
      <strong class="text-xs font-semibold" :class="isFailed ? 'text-[#b44b4b]' : 'text-ink'">
        {{ statusLabel }}
      </strong>
      <span class="tabular-nums font-semibold" :class="isFailed ? 'text-[#b44b4b]' : 'text-accent-ink'">
        {{ roundedPercent }}%
        <span v-if="elapsed != null" class="ml-1 font-normal text-muted">· {{ seconds(elapsed) }}</span>
      </span>
    </div>

    <!-- 2. 进度条 + 4 业务节点 -->
    <div class="space-y-2">
      <div class="h-2 w-full overflow-hidden rounded-full bg-accent-tint">
        <div
          class="h-full rounded-full transition-all duration-150"
          :class="[
            isFailed ? 'bg-[#d14343]' : 'bg-accent',
            pending && !isDone && !isFailed ? 'animate-pulse' : '',
          ]"
          :style="{ width: `${roundedPercent}%` }"
        />
      </div>

      <ol class="grid grid-cols-4 gap-1 text-[11px]">
        <li
          v-for="(node, index) in nodes"
          :key="node.label"
          class="flex items-center gap-1"
          :class="node.failed ? 'text-[#b44b4b] font-semibold' : node.done || node.active ? 'text-accent-ink font-medium' : 'text-muted'"
        >
          <span
            class="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-bold"
            :class="node.failed
              ? 'bg-[#fdecec] text-[#b44b4b] border border-[#f5c2c2]'
              : node.done
                ? 'bg-accent text-white'
                : node.active
                  ? 'border border-accent bg-white text-accent-ink'
                  : 'border border-line bg-white text-muted'"
          >
            {{ node.done ? '✓' : node.failed ? '!' : index + 1 }}
          </span>
          <span class="truncate">{{ node.label }}</span>
        </li>
      </ol>
    </div>

    <!-- 3. 单行摘要 -->
    <p class="text-[11px] leading-relaxed" :class="isFailed ? 'text-[#9e3a3a]' : 'text-muted'">
      {{ summaryText }}
    </p>
  </section>
</template>
