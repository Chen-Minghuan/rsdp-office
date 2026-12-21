<script setup lang="ts">
import { authEnabled } from '~/composables/useAuth'
import type { HomepageCaseId, HomepageImageId, HomepageSnapshot } from '~/utils/officeHomepage'
import { emptyHomepageSnapshot, homepageCases, homepageDefaults } from '~/utils/officeHomepage'
import { projectBenchPath, projectOverviewRoute } from '~/utils/projectBenchRoutes'

useHead({ title: 'RSDP | 办公空间设计' })

const auth = useAuth()
const workspace = useWorkspaceStore()
const api = useOfficeHomepageApi()
const snapshot = ref<HomepageSnapshot>(emptyHomepageSnapshot())
const copy = computed(() => ({ ...homepageDefaults.copy, ...snapshot.value.copy?.value }))
const cases = computed(() => homepageCases(snapshot.value))
const canManage = computed(() => auth.user.value?.role === 'ADMIN')
const canCreate = auth.canCreateProject
const workbenchRoute = computed(() => workspace.currentFloor ? projectOverviewRoute(workspace.currentFloor.floorId) : projectBenchPath)
const activeStyleId = ref<HomepageCaseId>('lobby')
const selectedCaseId = ref<HomepageCaseId | null>(null)
const activeStyle = computed(() => cases.value.find(item => item.id === activeStyleId.value) ?? cases.value[0])
const selectedCase = computed(() => cases.value.find(item => item.id === selectedCaseId.value))
const caseDialog = ref<HTMLDialogElement>()
const showroom = ref<HTMLElement>()
const gallery = ref<HTMLElement>()
const showCreate = ref(false)
const showEditor = ref(false)
const loadError = ref('')
const contentReady = ref(false)
const failedImages = ref<Partial<Record<HomepageImageId, string>>>({})
const loggingOut = ref(false)
const signOutError = ref('')
let observer: IntersectionObserver | undefined

function image(id: HomepageImageId) {
  const revision = snapshot.value.images[id]
  return revision ? api.image(id, revision) : api.defaultImage(id)
}

function defaultOnError(event: Event, id: HomepageImageId) {
  const element = event.currentTarget as HTMLImageElement
  const fallback = api.defaultImage(id)
  if (fallback && element.getAttribute('src') === fallback) return
  failedImages.value[id] = snapshot.value.images[id]
  if (fallback) element.src = fallback
}

function imageLabel(id: HomepageImageId) {
  const revision = snapshot.value.images[id]
  if (revision && revision !== failedImages.value[id]) return '管理员提供图'
  return api.defaultImage(id) ? 'AI 概念效果图' : '图片暂不可用'
}

async function load() {
  loadError.value = ''
  contentReady.value = false
  try {
    snapshot.value = await api.load() ?? emptyHomepageSnapshot()
    contentReady.value = true
  } catch {
    loadError.value = '已保存内容暂时无法读取，当前展示默认内容。'
  }
}

function scrollToGallery() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  gallery.value?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })
}

async function openCase(id: HomepageCaseId) {
  selectedCaseId.value = id
  await nextTick()
  caseDialog.value?.showModal()
}

async function signOut() {
  loggingOut.value = true
  signOutError.value = ''
  try {
    await auth.logout()
    workspace.$reset()
    useOfficeStore().$reset()
    await navigateTo('/login', { replace: true })
  } catch {
    signOutError.value = '退出登录失败，请重试。'
  } finally {
    loggingOut.value = false
  }
}

function observeReveals() {
  if (!observer || !showroom.value) return
  observer.disconnect()
  for (const element of showroom.value.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-visible)')) {
    if (element.getBoundingClientRect().top < window.innerHeight) element.classList.add('is-visible')
    else observer.observe(element)
  }
}

watch(() => cases.value.map(item => item.id).join(','), observeReveals, { flush: 'post' })

onMounted(() => {
  void load()
  const animate = 'IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!animate || !showroom.value) return
  observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      entry.target.classList.add('is-visible')
      observer?.unobserve(entry.target)
    }
  }, { threshold: 0.13 })
  observeReveals()
  showroom.value.classList.add('reveal-ready')
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <main ref="showroom" class="showroom">
    <section id="top" class="hero" aria-labelledby="homepage-title">
      <img :key="image('hero')" class="hero-cover" :src="image('hero')" alt="" fetchpriority="high" @error="defaultOnError($event, 'hero')">
      <header class="header wrap">
        <a class="brand" href="#top" aria-label="RSDP 首页"><b>RSDP<span>.</span></b><span class="brand-caption">{{ copy.brandCaption }}</span></a>
        <nav aria-label="首页导航"><a href="#gallery">{{ copy.navGallery }}</a><a v-if="activeStyle" href="#styles">{{ copy.navStyles }}</a></nav>
        <div class="header-controls">
          <button v-if="canManage" class="header-action" type="button" :disabled="!contentReady" @click="showEditor = true">首页管理</button>
          <NuxtLink class="header-action" :to="projectBenchPath">{{ copy.navWorkbench }}</NuxtLink>
        </div>
      </header>
      <div class="hero-body wrap">
        <p class="hero-label">{{ copy.heroLabel }}</p>
        <h1 id="homepage-title">{{ copy.heroTitle }}</h1>
        <p class="hero-description">{{ copy.heroDescription }}</p>
        <div class="actions">
          <NuxtLink class="showroom-button button-primary" :to="workbenchRoute">{{ copy.heroWorkbench }}</NuxtLink>
          <button v-if="canCreate" class="showroom-button button-outline" type="button" :disabled="workspace.loading" @click="showCreate = true">{{ copy.heroCreate }}</button>
        </div>
      </div>
      <div class="hero-footer wrap">
        <a class="scroll-link" href="#gallery" aria-label="向下浏览空间案例" @click.prevent="scrollToGallery">
          <span class="scroll-arrow" aria-hidden="true"></span>
        </a>
        <p><span>{{ copy.heroCaption }}</span><i aria-hidden="true"></i><b>{{ imageLabel('hero') }}</b></p>
      </div>
    </section>

    <div v-if="loadError" class="wrap homepage-message" role="status">
      {{ loadError }} <button type="button" @click="load">重试</button>
    </div>
    <section id="gallery" ref="gallery" class="gallery wrap" aria-labelledby="gallery-title">
      <div class="section-heading">
        <h2 id="gallery-title">{{ copy.galleryTitle }}</h2>
        <p>{{ copy.galleryDescription }}</p>
      </div>
      <div v-if="cases.length" class="gallery-grid">
        <article v-for="item in cases" :key="item.id" class="gallery-card" data-reveal>
          <button class="card-button" type="button" :aria-label="`查看案例：${item.title}`" @click="openCase(item.id)">
            <div class="card-photo">
              <img :key="image(item.id)" :src="image(item.id)" :alt="item.alt" width="768" height="512" loading="lazy" @error="defaultOnError($event, item.id)">
              <span class="photo-action" aria-hidden="true">＋</span>
            </div>
            <div class="card-caption">
              <div><h3>{{ item.title }}</h3><p>{{ item.space }} · {{ item.style }}</p></div>
              <span>{{ imageLabel(item.id) }}</span>
            </div>
          </button>
        </article>
      </div>
      <p v-else class="text-muted">暂无空间案例。</p>
    </section>

    <section v-if="activeStyle" id="styles" class="palette-section" aria-labelledby="styles-title">
      <div class="wrap palette-layout" data-reveal>
        <figure class="style-photo"><img :key="image(activeStyle.id)" :src="image(activeStyle.id)" :alt="activeStyle.alt" width="768" height="512" loading="lazy" @error="activeStyle && defaultOnError($event, activeStyle.id)"></figure>
        <div class="palette-copy">
          <h2 id="styles-title">{{ copy.stylesTitle }}</h2>
          <div class="style-options" role="group" aria-label="切换搭配风格">
            <button v-for="item in cases" :key="item.id" type="button" :aria-pressed="item.id === activeStyle.id" @click="activeStyleId = item.id">{{ item.style }}</button>
          </div>
          <h3>{{ activeStyle.style }} · {{ activeStyle.title }}</h3>
          <p>{{ activeStyle.note }}</p>
          <div class="swatches" aria-label="风格色板">
            <span v-for="(swatch, index) in activeStyle.palette" :key="index" class="swatch"><i :style="{ backgroundColor: swatch.color }" aria-hidden="true"></i>{{ swatch.name }}</span>
          </div>
          <p class="style-application">适合{{ activeStyle.space }} · {{ activeStyle.furniture }}</p>
        </div>
      </div>
    </section>

    <section class="next wrap" data-reveal aria-labelledby="next-title">
      <div><h2 id="next-title">{{ copy.nextTitle }}</h2><p>{{ copy.nextDescription }}</p></div>
      <div class="actions">
        <button v-if="canCreate" class="showroom-button button-primary" type="button" :disabled="workspace.loading" @click="showCreate = true">{{ copy.nextCreate }}</button>
        <NuxtLink class="showroom-button button-light" :to="workbenchRoute">{{ copy.nextWorkbench }}</NuxtLink>
      </div>
    </section>
    <footer class="page-footer wrap">
      <a class="brand" href="#top" aria-label="返回 RSDP 首页"><b>RSDP<span>.</span></b></a>
      <p>{{ copy.footerNote }}</p>
      <button v-if="authEnabled" type="button" :disabled="loggingOut" @click="signOut">退出登录</button>
      <p v-if="signOutError" role="alert">{{ signOutError }}</p>
    </footer>

    <dialog ref="caseDialog" class="case-dialog" aria-labelledby="showroom-case-title" @close="selectedCaseId = null" @click.self="caseDialog?.close()">
      <div v-if="selectedCase">
        <header class="dialog-heading">
          <div><p>{{ selectedCase.space }} · {{ selectedCase.style }}</p><h2 id="showroom-case-title">{{ selectedCase.title }}</h2></div>
          <button class="close" type="button" aria-label="关闭案例详情" @click="caseDialog?.close()"><AppIcon name="close" /></button>
        </header>
        <img :key="image(selectedCase.id)" :src="image(selectedCase.id)" :alt="selectedCase.alt" width="768" height="512" @error="defaultOnError($event, selectedCase.id)">
        <p class="case-note">{{ selectedCase.note }}</p>
        <dl class="case-facts"><dt>材质建议</dt><dd>{{ selectedCase.material }}</dd><dt>家具搭配</dt><dd>{{ selectedCase.furniture }}</dd></dl>
        <p class="dialog-meta">{{ imageLabel(selectedCase.id) }}</p>
      </div>
    </dialog>
    <ProjectCreateDialog v-if="showCreate && canCreate" @close="showCreate = false" />
    <OfficeHomepageEditor v-if="showEditor && canManage" v-model:snapshot="snapshot" @close="showEditor = false" />
  </main>
</template>

<style scoped src="~/assets/css/office-homepage.css"></style>
