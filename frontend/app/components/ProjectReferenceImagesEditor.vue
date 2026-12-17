<script setup lang="ts">
import type { ProjectReferenceImage } from '~/types/workspace'
import { FLOOR_REFERENCE_ACCEPT, FLOOR_REFERENCE_MAX, floorReferenceFromUpload } from '~/utils/floorReferences'

const props = withDefaults(defineProps<{
  images: ProjectReferenceImage[]
  disabled?: boolean
  max?: number
  heading?: string
  itemLabel?: string
  hint?: string
  listMode?: 'grid' | 'cards' | 'names' | 'hidden'
}>(), { disabled: false, max: FLOOR_REFERENCE_MAX, heading: '参考图片', itemLabel: '参考图片', hint: '', listMode: 'grid' })

const emit = defineEmits<{
  'add-images': [ProjectReferenceImage[]]
  'remove-image': [string]
  'keep-only-image': [string]
  'replace-images': [ProjectReferenceImage[]]
  'uploading-change': [boolean]
}>()

const officeApi = useOfficeApi()
const uploading = ref(false)
const error = ref('')
const previewImage = ref<{ src: string; alt: string } | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const hasOverflow = computed(() => props.images.length > props.max)

function setUploading(value: boolean) {
  uploading.value = value
  emit('uploading-change', value)
}

const uploadButtonLabel = computed(() => {
  if (uploading.value) return '上传中…'
  if (props.max === 1 && props.images.length > 0) return `替换${props.itemLabel}`
  return `上传${props.itemLabel}`
})

const uploadButtonClass = computed(() => props.listMode === 'names'
  ? 'inline-block text-left font-semibold text-accent-ink hover:underline disabled:opacity-50'
  : 'inline-flex items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold hover:bg-cream disabled:opacity-50')

function previewUrl(url: string) {
  return sameOriginAssetUrl(url)
}

async function pickFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length || props.disabled || uploading.value) return
  error.value = ''
  if (props.max === 1) {
    if (files.length > 1) {
      error.value = `${props.itemLabel}不能超过 1 张`
      return
    }
  } else if (props.images.length + files.length > props.max) {
    error.value = `${props.itemLabel}不能超过 ${props.max} 张`
    return
  }
  setUploading(true)
  try {
    const urls = await officeApi.uploadImages(files)
    const added = urls.map((url, index) => floorReferenceFromUpload(url, files[index]))
    if (props.max === 1) emit('replace-images', added)
    else emit('add-images', added)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '图片上传失败'
  } finally {
    setUploading(false)
  }
}

function removeImage(index: number) {
  // 上传完成前保留原列表，避免删除保存与上传结果同时提交。
  if (props.disabled || uploading.value) return
  const target = props.images[index]
  if (target) emit('remove-image', target.url)
}

function keepOnlyImage(index: number) {
  if (props.disabled || uploading.value) return
  const target = props.images[index]
  if (!target) return
  error.value = ''
  emit('keep-only-image', target.url)
}
</script>

<template>
  <section class="grid gap-3" data-testid="reference-images-editor">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-semibold">{{ heading }}</h3>
      <button v-if="!disabled && listMode !== 'cards'" type="button" :class="uploadButtonClass"
        :disabled="uploading" data-testid="upload-reference-image" @click="fileInput?.click()">
        <AppIcon v-if="listMode !== 'names'" name="photo" size="4" />{{ uploadButtonLabel }}
      </button>
      <input ref="fileInput" type="file" :accept="FLOOR_REFERENCE_ACCEPT" :multiple="max > 1" class="hidden" @change="pickFiles">
    </div>
    <p v-if="hasOverflow" data-testid="reference-image-overflow-hint"
      class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
      <template v-if="max === 1">
        当前共有 {{ images.length }} 张历史{{ itemLabel }}，现仅支持保留 1 张：请点击某张图片的「保留此图」，或直接点击「替换{{ itemLabel }}」覆盖。
      </template>
      <template v-else>
        当前共有 {{ images.length }} 张{{ itemLabel }}，最多保留 {{ max }} 张，请先删除多余图片。
      </template>
    </p>
    <div v-if="images.length && listMode === 'grid'" class="grid grid-cols-3 gap-3">
      <figure v-for="(image, index) in images" :key="image.url" data-testid="reference-image"
        class="relative overflow-hidden rounded-xl border border-line bg-bg">
        <img :src="previewUrl(image.url)" :alt="image.name || itemLabel" class="h-24 w-full object-cover">
        <figcaption class="flex items-center justify-between gap-2 px-2 py-1 text-xs text-muted">
          <span class="min-w-0 truncate">{{ image.name || itemLabel }}</span>
          <button v-if="!disabled && max === 1 && images.length > 1" type="button"
            data-testid="keep-only-reference-image" :disabled="uploading"
            class="shrink-0 font-semibold text-bronze hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            @click="keepOnlyImage(index)">保留此图</button>
        </figcaption>
        <button v-if="!disabled" type="button" :aria-label="`删除${itemLabel} ${index + 1}`" data-testid="remove-reference-image"
          :disabled="uploading" class="absolute right-1 top-1 rounded-lg bg-white/90 p-1 text-muted hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          @click="removeImage(index)"><AppIcon name="trash" size="4" /></button>
      </figure>
    </div>
    <div v-if="listMode === 'cards'" class="flex min-w-0 items-center gap-3">
      <ul v-if="images.length" data-testid="reference-image-names"
        class="media-strip flex min-w-0 flex-1 gap-3 overflow-x-auto pb-1">
        <li v-for="(image, index) in images" :key="image.url" data-testid="reference-image"
          class="group relative w-44 shrink-0 border border-line bg-bg">
          <button type="button" class="block w-full cursor-zoom-in p-0" :aria-label="`放大${image.name || itemLabel}`"
            @click="previewImage = { src: previewUrl(image.url), alt: image.name || itemLabel }">
            <img :src="previewUrl(image.url)" :alt="image.name || itemLabel" loading="lazy"
              class="aspect-[4/3] w-full object-cover">
          </button>
          <span class="block truncate px-2 py-1 text-xs text-muted">{{ image.name || itemLabel }}</span>
          <button v-if="!disabled" type="button" :aria-label="`删除${itemLabel} ${index + 1}`" data-testid="remove-reference-image"
            :disabled="uploading"
            class="absolute right-1 top-1 z-10 rounded-lg bg-red-600 p-1 text-white opacity-100 transition-opacity hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
            @click="removeImage(index)"><AppIcon name="trash" size="4" /></button>
        </li>
      </ul>
      <button v-if="!disabled" type="button" :aria-label="uploadButtonLabel" :title="uploadButtonLabel"
        :disabled="uploading" data-testid="upload-reference-image"
        class="reference-upload-button ml-auto inline-flex h-10 w-10 shrink-0 items-center justify-center bg-[#693299] text-white hover:bg-[#55277e] disabled:cursor-not-allowed disabled:opacity-50"
        @click="fileInput?.click()">
        <AppIcon name="plus" size="7" />
      </button>

    </div>
    <ul v-if="images.length && listMode === 'names'" data-testid="reference-image-names"
      class="grid gap-1 text-sm">
      <li v-for="(image, index) in images" :key="image.url" class="flex min-w-0 items-center justify-between gap-2">
        <span class="truncate">{{ image.name || itemLabel }}</span>
        <button v-if="!disabled" type="button" :aria-label="`删除${itemLabel} ${index + 1}`" data-testid="remove-reference-image"
          :disabled="uploading" class="shrink-0 p-1 text-muted hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
          @click="removeImage(index)"><AppIcon name="trash" size="4" /></button>
      </li>
    </ul>
    <p v-if="error" role="alert" class="text-xs text-red-700">{{ error }}</p>
    <ImageLightbox v-if="previewImage" :src="previewImage.src" :alt="previewImage.alt"
      @close="previewImage = null" />
  </section>
</template>

<style scoped>
.media-strip { scrollbar-width: none; -ms-overflow-style: none; }
.media-strip::-webkit-scrollbar { display: none; width: 0; height: 0; }
.reference-upload-button { border-radius: 999px !important; }
.reference-upload-button :deep(svg) { stroke-width: 3; }
</style>
