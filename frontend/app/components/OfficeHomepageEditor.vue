<script setup lang="ts">
import type { HomepageCase, HomepageCaseId, HomepageCopy, HomepageImageId, HomepageSnapshot } from '~/utils/officeHomepage'
import { homepageCases, homepageDefaults, isDefaultHomepageCase } from '~/utils/officeHomepage'

const emit = defineEmits<{ close: [] }>()
const snapshot = defineModel<HomepageSnapshot>('snapshot', { required: true })
const api = useOfficeHomepageApi()
const dialog = ref<HTMLDialogElement>()
type Tab = 'copy' | 'cases'
const tabs: { id: Tab; label: string }[] = [
  { id: 'copy', label: '首页文案与封面' }, { id: 'cases', label: '案例与风格' },
]
const tab = ref<Tab>('copy')
const busy = ref(false)
const status = ref('')
const error = ref('')
const availableCases = computed(() => homepageCases(snapshot.value))
const selectedCase = ref<HomepageCaseId | null>(availableCases.value[0]?.id ?? null)
const adding = ref(false)
const confirmingRemoval = ref(false)
const copyDraft = ref<HomepageCopy>({ ...homepageDefaults.copy, ...snapshot.value.copy?.value })
const copyRevision = ref(snapshot.value.copy?.revision ?? null)
interface PhotoDraft {
  imageRevision: string | null
  file?: File
  preview?: string
  restoreDefaultImage: boolean
}
interface CaseDraft extends PhotoDraft {
  value: HomepageCase
  revision: string | null
}
const coverDraft = ref<PhotoDraft>({ imageRevision: snapshot.value.images.hero ?? null, restoreDefaultImage: false })
const coverPhoto = computed(() => coverDraft.value.preview ?? (coverDraft.value.restoreDefaultImage ? api.defaultImage('hero') : previewImage('hero')))
const drafts = new Map<HomepageCaseId | null, CaseDraft>()

function newCaseDraft(id: HomepageCaseId | null): CaseDraft {
  const published = availableCases.value.find(item => item.id === id)
  const value: HomepageCase = published ? {
    title: published.title, space: published.space, style: published.style, alt: published.alt,
    note: published.note, material: published.material, furniture: published.furniture,
    palette: published.palette.map(swatch => ({ ...swatch })),
  } : {
    title: '', space: '', style: '', alt: '', note: '', material: '', furniture: '',
    palette: [
      { name: '主色', color: '#d6c6b6' }, { name: '配色', color: '#856e5d' }, { name: '点缀色', color: '#4f655b' },
    ],
  }
  return {
    value, revision: id ? snapshot.value.cases[id]?.revision ?? null : null,
    imageRevision: id ? snapshot.value.images[id] ?? null : null, restoreDefaultImage: false,
  }
}

const caseDraft = ref<CaseDraft>(newCaseDraft(selectedCase.value))
drafts.set(selectedCase.value, caseDraft.value)
const defaultCase = computed(() => {
  const id = selectedCase.value
  return id && isDefaultHomepageCase(id) ? homepageDefaults.cases[id] : undefined
})
const currentCase = computed(() => availableCases.value.find(item => item.id === selectedCase.value))
const casePhoto = computed(() => {
  if (caseDraft.value.preview) return caseDraft.value.preview
  const id = selectedCase.value
  if (!id) return
  if (caseDraft.value.restoreDefaultImage) return api.defaultImage(id)
  return previewImage(id)
})

function selectCase(id: HomepageCaseId | null, newEntry = false) {
  selectedCase.value = id
  adding.value = newEntry
  confirmingRemoval.value = false
  caseDraft.value = drafts.get(id) ?? newCaseDraft(id)
  drafts.set(id, caseDraft.value)
  status.value = ''
  error.value = ''
}

function releasePhoto(draft: PhotoDraft) {
  if (draft.preview) URL.revokeObjectURL(draft.preview)
  draft.preview = undefined
  draft.file = undefined
}

function startNewCase() {
  selectCase(null, true)
}

function cancelNewCase() {
  const draft = drafts.get(null)
  if (draft) releasePhoto(draft)
  drafts.delete(null)
  selectCase(availableCases.value[0]?.id ?? null)
}

const groups: { title: string; cover?: boolean; fields: { key: keyof HomepageCopy; label: string; max: number; multiline?: boolean }[] }[] = [
  { title: '首屏封面与文案', cover: true, fields: [
    { key: 'heroTitle', label: '首屏主标题', max: 36, multiline: true },
    { key: 'heroDescription', label: '首屏介绍', max: 140, multiline: true },
    { key: 'heroLabel', label: '首屏眉题', max: 34 },
    { key: 'heroCaption', label: '封面图片说明', max: 28 },
    { key: 'heroWorkbench', label: '体验按钮', max: 12 },
    { key: 'heroCreate', label: '新建按钮', max: 12 },
  ] },
  { title: '导航', fields: [
    { key: 'brandCaption', label: '品牌副标题', max: 18 },
    { key: 'navGallery', label: '图库导航', max: 14 },
    { key: 'navStyles', label: '风格导航', max: 14 },
    { key: 'navWorkbench', label: '工作台导航', max: 14 },
  ] },
  { title: '图库与风格', fields: [
    { key: 'galleryTitle', label: '图库标题', max: 24 },
    { key: 'stylesTitle', label: '风格区标题', max: 24 },
    { key: 'galleryDescription', label: '图库介绍', max: 120, multiline: true },
  ] },
  { title: '底部行动区和页脚', fields: [
    { key: 'nextTitle', label: '行动区标题', max: 32 },
    { key: 'footerNote', label: '页脚说明', max: 80 },
    { key: 'nextDescription', label: '行动区介绍', max: 100, multiline: true },
    { key: 'nextCreate', label: '新建按钮', max: 12 },
    { key: 'nextWorkbench', label: '工作台按钮', max: 12 },
  ] },
]
const caseFields: { key: Exclude<keyof HomepageCase, 'palette'>; label: string; max: number }[] = [
  { key: 'title', label: '案例名称', max: 36 }, { key: 'space', label: '空间类型', max: 18 },
  { key: 'style', label: '风格名称', max: 18 }, { key: 'alt', label: '图片描述', max: 90 },
  { key: 'note', label: '案例介绍', max: 280 },
  { key: 'material', label: '材质建议', max: 120 },
  { key: 'furniture', label: '家具搭配', max: 120 },
]

function previewImage(id: HomepageImageId) {
  const revision = snapshot.value.images[id]
  return revision ? api.image(id, revision) : api.defaultImage(id)
}

function fallBackPreview(event: Event, id: HomepageImageId) {
  const element = event.currentTarget as HTMLImageElement
  const fallback = api.defaultImage(id)
  if (fallback && element.getAttribute('src') !== fallback) element.src = fallback
}

async function checkedPhoto(file: File) {
  if (file.size > 5 * 1024 * 1024) throw new Error('请选择 5 MB 以内的图片。')
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('请选择 JPG、PNG 或 WebP 图片。')
  if ('createImageBitmap' in window) {
    const decoded = await createImageBitmap(file).catch(() => { throw new Error('图片无法读取，请换一张。') })
    decoded.close()
  }
  return file
}

function takeFile(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  return file
}

async function choosePhoto(event: Event, draft: PhotoDraft, feedback: string) {
  const file = takeFile(event)
  if (!file) return
  await save(async () => {
    await checkedPhoto(file)
    releasePhoto(draft)
    draft.file = file
    draft.preview = URL.createObjectURL(file)
    draft.restoreDefaultImage = false
    return feedback
  })
}

function restorePhoto(draft: PhotoDraft, feedback: string) {
  releasePhoto(draft)
  draft.restoreDefaultImage = true
  error.value = ''
  status.value = feedback
}

async function save(action: () => Promise<string>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  status.value = ''
  try {
    status.value = await action()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存失败，请重试。'
  } finally {
    busy.value = false
  }
}

function saveCopy() {
  return save(async () => {
    const draft = coverDraft.value
    const result = await api.saveCopy({
      revision: copyRevision.value, imageRevision: draft.imageRevision,
      restoreDefaultImage: draft.restoreDefaultImage, value: copyDraft.value,
    }, draft.file)
    const images = { ...snapshot.value.images }
    if (result.imageRevision) images.hero = result.imageRevision
    else delete images.hero
    snapshot.value = { ...snapshot.value, copy: result.copy, images }
    copyRevision.value = result.copy.revision
    copyDraft.value = { ...result.copy.value }
    resetCoverDraft()
    return '首页文案与封面已保存。'
  })
}

function saveCase() {
  const id = selectedCase.value
  const draft = caseDraft.value
  return save(async () => {
    const file = draft.file
    if (id === null && !file) throw new Error('请先为新案例选择一张图片。')
    const result = id === null
      ? await api.createCase(draft.value, file!)
      : await api.saveCase(id, {
        revision: draft.revision, imageRevision: draft.imageRevision,
        restoreDefaultImage: draft.restoreDefaultImage, value: draft.value,
      }, file)
    const images = { ...snapshot.value.images }
    if (result.imageRevision) images[result.id] = result.imageRevision
    else delete images[result.id]
    snapshot.value = { ...snapshot.value, cases: { ...snapshot.value.cases, [result.id]: result.entry }, images }
    releasePhoto(draft)
    drafts.delete(id)
    selectCase(result.id)
    return id === null ? '案例已新增，图库和风格区已更新。' : '案例已保存，图库和风格区已更新。'
  })
}

function removeCase() {
  const id = selectedCase.value
  if (id === null) return
  const draft = caseDraft.value
  return save(async () => {
    await api.removeCase(id, draft.revision, draft.imageRevision)
    const cases = { ...snapshot.value.cases }
    const images = { ...snapshot.value.images }
    delete cases[id]
    delete images[id]
    const removedCases = [...(snapshot.value.removedCases ?? []), id]
    snapshot.value = { ...snapshot.value, cases, images, removedCases }
    releasePhoto(draft)
    drafts.delete(id)
    selectCase(availableCases.value[0]?.id ?? null)
    return '案例已删除，图库和风格区已更新。'
  })
}

function loadDefaultCase() {
  const value = defaultCase.value
  if (!value) return
  caseDraft.value.value = { ...value, palette: value.palette.map(swatch => ({ ...swatch })) }
  status.value = '已载入默认内容，保存后生效。'
}

function resetCoverDraft() {
  releasePhoto(coverDraft.value)
  coverDraft.value = { imageRevision: snapshot.value.images.hero ?? null, restoreDefaultImage: false }
}

function reloadContent() {
  return save(async () => {
    snapshot.value = await api.load()
    copyRevision.value = snapshot.value.copy?.revision ?? null
    copyDraft.value = { ...homepageDefaults.copy, ...snapshot.value.copy?.value }
    resetCoverDraft()
    drafts.forEach(releasePhoto)
    drafts.clear()
    selectCase(availableCases.value[0]?.id ?? null)
    return '已重新读取已保存的首页内容。'
  })
}

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => {
  releasePhoto(coverDraft.value)
  drafts.forEach(releasePhoto)
})
</script>

<template>
  <dialog
    ref="dialog"
    class="homepage-editor"
    aria-labelledby="homepage-editor-title"
    @cancel.prevent="!busy && emit('close')"
  >
    <header class="flex items-start justify-between gap-4">
      <div>
        <p class="text-sm text-muted">系统管理员</p>
        <h2 id="homepage-editor-title" class="mt-1 text-2xl font-bold">首页内容管理</h2>
      </div>
      <button type="button" class="border border-line p-2 text-muted disabled:opacity-50" aria-label="关闭首页内容管理" :disabled="busy" @click="emit('close')">
        <AppIcon name="close" />
      </button>
    </header>
    <p class="mt-3 text-sm text-muted">保存后，登录用户会看到同一份首页内容。</p>
    <div class="mt-4 flex gap-3 border-b border-line" role="group" aria-label="内容管理分类">
      <button
        v-for="item in tabs" :key="item.id" type="button"
        class="border-b-2 px-2 pb-2 text-sm font-semibold"
        :class="tab === item.id ? 'border-accent text-accent-ink' : 'border-transparent text-muted'"
        :aria-pressed="tab === item.id" :disabled="busy"
        @click="tab = item.id; status = ''; error = ''"
      >{{ item.label }}</button>
    </div>
    <div class="editor-scroll">
      <form v-show="tab === 'copy'" class="grid gap-5" @submit.prevent="saveCopy">
        <fieldset v-for="group in groups" :key="group.title" :disabled="busy" class="min-w-0">
          <legend class="mb-2 font-semibold">{{ group.title }}</legend>
          <div :class="{ 'media-editor': group.cover }">
            <div v-if="group.cover" class="grid content-start gap-2">
              <img :key="coverPhoto" :src="coverPhoto" alt="首屏封面预览" width="480" height="270" class="cover-preview" @error="fallBackPreview($event, 'hero')">
              <div class="flex flex-wrap gap-2">
                <label class="editor-primary relative focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
                  更换封面<input type="file" accept="image/jpeg,image/png,image/webp" class="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="选择首屏封面" @change="choosePhoto($event, coverDraft, '封面已选，保存首页后生效。')">
                </label>
                <button
                  v-if="(coverDraft.file || coverDraft.imageRevision) && !coverDraft.restoreDefaultImage"
                  class="editor-secondary" type="button" @click="restorePhoto(coverDraft, '已选用默认封面，保存首页后生效。')"
                >使用默认封面</button>
              </div>
              <p class="text-xs text-muted">JPG、PNG、WebP，单张不超过 5 MB。</p>
            </div>
            <div class="grid min-w-0 content-start gap-3 sm:grid-cols-2">
              <label v-for="field in group.fields" :key="field.key" class="editor-field" :class="{ 'sm:col-span-2': field.multiline }">
                {{ field.label }}
                <textarea v-if="field.multiline" v-model="copyDraft[field.key]" rows="2" required :maxlength="field.max" />
                <input v-else v-model="copyDraft[field.key]" required :maxlength="field.max">
              </label>
            </div>
          </div>
        </fieldset>
        <div class="editor-actions">
          <button class="editor-secondary" type="button" :disabled="busy" @click="copyDraft = { ...homepageDefaults.copy }; status = '已载入默认文案，保存后生效。'">载入默认文案</button>
          <button class="editor-primary" type="submit" :disabled="busy">保存首页</button>
        </div>
      </form>

      <section v-show="tab === 'cases'" class="grid gap-4" aria-label="案例与风格">
        <div class="flex items-center justify-between gap-3">
          <h3 class="font-semibold">首页案例（{{ availableCases.length }}）</h3>
          <button type="button" class="editor-secondary" :disabled="busy" @click="startNewCase">＋ 新增案例</button>
        </div>
        <div v-if="availableCases.length" class="case-picker" role="group" aria-label="选择案例">
          <button
            v-for="item in availableCases" :key="item.id" type="button" class="case-choice"
            :aria-label="'选择案例：' + item.title" :aria-pressed="selectedCase === item.id" :disabled="busy"
            @click="selectCase(item.id)"
          >
            <img :src="previewImage(item.id)" alt="" width="96" height="64" loading="lazy" @error="fallBackPreview($event, item.id)">
            <span>{{ item.title }}</span>
          </button>
        </div>
        <p v-else-if="!adding" class="text-sm text-muted">当前首页没有案例，可以新增一条。</p>
        <form v-if="selectedCase || adding" class="grid gap-4" @submit.prevent="saveCase">
          <fieldset class="min-w-0" :disabled="busy">
            <legend class="mb-2 font-semibold">{{ adding ? '新增案例' : currentCase?.title }}</legend>
            <div class="media-editor">
              <div class="grid content-start gap-2">
                <img
                  v-if="casePhoto" :key="casePhoto" :src="casePhoto" :alt="caseDraft.value.alt || '案例图片预览'"
                  class="case-image" width="360" height="232" @error="selectedCase && fallBackPreview($event, selectedCase)"
                >
                <div v-else class="case-image grid place-items-center text-sm text-muted">选择一张案例图片</div>
                <div class="flex flex-wrap gap-2">
                  <label class="editor-primary relative focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
                    {{ casePhoto ? '更换案例图片' : '上传案例图片' }}
                    <input type="file" accept="image/jpeg,image/png,image/webp" class="absolute inset-0 w-full cursor-pointer opacity-0" aria-label="选择案例图片" @change="choosePhoto($event, caseDraft, '图片已选，保存案例后生效。')">
                  </label>
                  <button
                    v-if="defaultCase && (caseDraft.file || caseDraft.imageRevision) && !caseDraft.restoreDefaultImage"
                    class="editor-secondary" type="button" @click="restorePhoto(caseDraft, '已选用默认图片，保存案例后生效。')"
                  >使用默认图片</button>
                </div>
                <p class="text-xs text-muted">JPG、PNG、WebP，单张不超过 5 MB。</p>
              </div>
              <div class="grid content-start gap-2">
                <label v-for="field in caseFields.slice(0, 4)" :key="field.key" class="editor-field">
                  {{ field.label }}<input v-model="caseDraft.value[field.key]" required :maxlength="field.max">
                </label>
              </div>
            </div>
          </fieldset>
          <fieldset class="grid min-w-0 gap-3 sm:grid-cols-2" :disabled="busy">
            <legend class="mb-2 font-semibold">案例说明与搭配</legend>
            <label v-for="field in caseFields.slice(4)" :key="field.key" class="editor-field" :class="{ 'sm:col-span-2': field.key === 'note' }">
              {{ field.label }}<textarea v-model="caseDraft.value[field.key]" rows="2" required :maxlength="field.max" />
            </label>
          </fieldset>
          <fieldset class="grid min-w-0 gap-3 sm:grid-cols-3" :disabled="busy">
            <legend class="mb-2 font-semibold">风格色板</legend>
            <div v-for="(swatch, index) in caseDraft.value.palette" :key="index" class="flex items-end gap-2">
              <label class="editor-field min-w-0 flex-1">色名 {{ index + 1 }}<input v-model="swatch.name" required maxlength="16"></label>
              <input v-model="swatch.color" type="color" class="h-10 w-10 shrink-0" :aria-label="'颜色 ' + (index + 1)">
            </div>
          </fieldset>
          <div class="editor-actions">
            <template v-if="confirmingRemoval">
              <p class="mr-auto self-center text-sm text-red-700">确认从首页图库和风格区删除「{{ currentCase?.title }}」？</p>
              <button class="editor-secondary" type="button" :disabled="busy" @click="confirmingRemoval = false">取消删除</button>
              <button class="editor-primary editor-danger" type="button" :disabled="busy" @click="removeCase">确认删除</button>
            </template>
            <template v-else>
              <button v-if="selectedCase" class="editor-secondary mr-auto text-red-700" type="button" :disabled="busy" @click="confirmingRemoval = true">删除案例</button>
              <button v-if="adding" class="editor-secondary" type="button" :disabled="busy" @click="cancelNewCase">取消新增</button>
              <button v-if="defaultCase" class="editor-secondary" type="button" :disabled="busy" @click="loadDefaultCase">载入默认文案</button>
              <button class="editor-primary" type="submit" :disabled="busy">{{ adding ? '新增并发布' : '保存案例' }}</button>
            </template>
          </div>
        </form>
      </section>
    </div>
    <div class="mt-3 flex min-h-7 flex-wrap items-center justify-between gap-2">
      <p v-if="error" class="text-sm text-red-700" role="alert">{{ error }}</p>
      <p v-else class="text-sm text-accent-ink" role="status">{{ busy ? '正在处理…' : status }}</p>
      <button v-if="error" type="button" class="text-sm text-accent-ink underline" :disabled="busy" @click="reloadContent">重新读取并放弃未保存修改</button>
    </div>
  </dialog>
</template>

<style scoped>
.homepage-editor {
  inset: 0;
  margin: auto;
  width: min(760px, calc(100% - 28px));
  max-height: calc(100dvh - 28px);
  overflow: auto;
  border: 1px solid var(--color-line);
  border-radius: 12px !important;
  padding: clamp(16px, 3vw, 25px);
  background: white;
  color: var(--color-ink);
}
.homepage-editor::backdrop { background: #211925b9; }
.editor-scroll { max-height: 60dvh; overflow-y: auto; padding: 12px 8px 4px 2px; }
.editor-field { display: grid; gap: 5px; align-content: start; font-size: .875rem; color: var(--color-muted); }
.editor-field :is(input, textarea, select) { width: 100%; border: 1px solid var(--color-line); padding: 8px 10px; color: var(--color-ink); }
.editor-actions { position: sticky; bottom: 0; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding-top: 9px; background: white; }
.editor-primary,.editor-secondary { display: inline-flex; align-items: center; justify-content: center; min-height: 38px; padding: 6px 10px; border: 1px solid var(--color-line); font-size: .875rem; }
.editor-primary { border-color: var(--color-accent); color: white; background: var(--color-accent); }
.editor-primary:disabled,.editor-secondary:disabled { cursor: wait; opacity: .55; }
.case-picker { display: grid; grid-auto-flow: column; grid-auto-columns: 106px; gap: 7px; overflow-x: auto; padding: 3px 3px 9px; }
.case-choice { display: grid; gap: 5px; padding: 4px; border: 1px solid var(--color-line); text-align: left; font-size: .79rem; }
.case-choice img { width: 100%; height: 59px; object-fit: cover; }
.case-choice span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.case-choice[aria-pressed=true] { border-color: var(--color-accent); background: var(--color-accent-tint); }
.media-editor { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 14px; }
.cover-preview { width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; background: var(--color-bg); }
.case-image { width: 100%; height: auto; max-height: 214px; aspect-ratio: 1.55; object-fit: cover; background: var(--color-bg); }
.editor-danger { background: #a52131; border-color: #a52131; }
@media (max-width: 520px) {
  .editor-scroll { max-height: 54dvh; }
  .media-editor { grid-template-columns: minmax(0, 1fr); }
}
</style>
