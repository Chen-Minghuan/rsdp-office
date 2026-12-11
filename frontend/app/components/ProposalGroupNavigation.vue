<script setup lang="ts">
import { filterProposalSpaceSearch, type ProposalSpaceSearchEntry } from '~/utils/proposalGroupNavigation'

interface NavSpace {
  zoneId: string
  name: string
  areaText: string
  amountText: string
  moduleCount: number
  status: string
}

interface NavGroup {
  id: string
  name: string
  floorLabel: string
  areaText: string
  amountText: string
  moduleCount: number
  spaceCount: number
  confirmed: boolean
  spaces: NavSpace[]
}

const props = defineProps<{
  groups: NavGroup[]
  floors: Array<{ floorId: string; floorName: string }>
  currentFloorId: string
  activeGroupId: string | null
  activeSpaceId: string | null
  expandedGroupIds: string[]
  switching?: boolean
  searchEntries: ProposalSpaceSearchEntry[]
  searchLoading?: boolean
  searchError?: string
}>()

const emit = defineEmits<{
  (event: 'select-floor', floorId: string): void
  (event: 'select-group', groupId: string): void
  (event: 'select-space', groupId: string, spaceId: string): void
  (event: 'open-search'): void
  (event: 'select-search-result', entry: ProposalSpaceSearchEntry): void
}>()

const searchOpen = useState('proposal-space-search-open', () => false)
const searchQuery = useState('proposal-space-search-query', () => '')
const expandedSearchGroups = ref<string[]>([])
const searchInput = ref<HTMLInputElement | null>(null)
const searchResults = computed(() => filterProposalSpaceSearch(props.searchEntries, searchQuery.value))
const searchGroups = computed(() => {
  const groups = new Map<string, { floorId: string, floorName: string, groupName: string, spaces: ProposalSpaceSearchEntry[] }>()
  for (const entry of props.searchEntries) {
    const groupName = entry.groupName || `${entry.floorName}空间`
    const key = `${entry.floorId}:${groupName}`
    const group = groups.get(key) || { floorId: entry.floorId, floorName: entry.floorName, groupName, spaces: [] }
    group.spaces.push(entry)
    groups.set(key, group)
  }
  return [...groups.values()]
})
const floorOpen = ref(false)
const floorShell = ref<HTMLElement | null>(null)
const floorTrigger = ref<HTMLButtonElement | null>(null)
const floorMenuId = useId()
const floorChoices = computed(() => props.floors.length
  ? props.floors
  : [{ floorId: props.currentFloorId, floorName: props.currentFloorId || '当前楼层' }])
const currentFloorName = computed(() => floorChoices.value.find(floor => floor.floorId === props.currentFloorId)?.floorName || props.currentFloorId)

function focusFloorOption(index: number) {
  const options = floorShell.value?.querySelectorAll<HTMLButtonElement>('[data-testid="proposal-floor-option"]')
  if (!options?.length) return
  options[(index + options.length) % options.length]?.focus()
}

function openFloorMenu() {
  if (props.switching) return
  floorOpen.value = true
  const currentIndex = Math.max(0, floorChoices.value.findIndex(floor => floor.floorId === props.currentFloorId))
  void nextTick(() => focusFloorOption(currentIndex))
}

function closeFloorMenu(restoreFocus = false) {
  floorOpen.value = false
  if (restoreFocus) void nextTick(() => floorTrigger.value?.focus())
}

function toggleFloorMenu() {
  if (floorOpen.value) closeFloorMenu()
  else openFloorMenu()
}

function chooseFloor(floorId: string) {
  closeFloorMenu(true)
  emit('select-floor', floorId)
}

function onFloorTriggerKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  if (!floorOpen.value) openFloorMenu()
}

function onFloorOptionKeydown(event: KeyboardEvent, index: number) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    focusFloorOption(index + (event.key === 'ArrowDown' ? 1 : -1))
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    focusFloorOption(event.key === 'Home' ? 0 : floorChoices.value.length - 1)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    closeFloorMenu(true)
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  if (floorOpen.value && !floorShell.value?.contains(event.target as Node)) closeFloorMenu()
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (floorOpen.value && event.key === 'Escape') closeFloorMenu(true)
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
})
watch(() => props.switching, value => {
  if (value) closeFloorMenu()
})

function openSearch() {
  closeFloorMenu()
  expandedSearchGroups.value = []
  searchOpen.value = true
  emit('open-search')
  void nextTick(() => searchInput.value?.focus())
}

function closeSearch() {
  searchOpen.value = false
  searchQuery.value = ''
  expandedSearchGroups.value = []
}

function searchGroupKey(floorId: string, groupName: string) {
  return `${floorId}:${groupName}`
}

function isSearchGroupExpanded(floorId: string, groupName: string) {
  return expandedSearchGroups.value.includes(searchGroupKey(floorId, groupName))
}

function toggleSearchGroup(floorId: string, groupName: string) {
  const key = searchGroupKey(floorId, groupName)
  expandedSearchGroups.value = expandedSearchGroups.value.includes(key)
    ? expandedSearchGroups.value.filter(item => item !== key)
    : [...expandedSearchGroups.value, key]
}

function chooseSearchResult(entry: ProposalSpaceSearchEntry) {
  emit('select-search-result', entry)
}

function isActiveSearchEntry(entry: ProposalSpaceSearchEntry) {
  return entry.floorId === props.currentFloorId && entry.zoneId === props.activeSpaceId
}

function isExpanded(groupId: string) {
  return props.expandedGroupIds.includes(groupId)
}
</script>

<template>
  <aside class="group-nav-card" :class="{ switching }" data-testid="proposal-group-nav">
    <div class="nav-head" :class="{ 'search-mode': searchOpen }">
      <div v-if="searchOpen" class="space-search-head">
        <AppIcon name="search" size="4" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="text"
          placeholder="搜索所有楼层的空间名称"
          aria-label="搜索所有楼层的空间名称"
          data-testid="proposal-space-search-input"
          @keydown.esc="closeSearch"
        >
        <button type="button" class="space-search-close" aria-label="关闭空间搜索" data-testid="proposal-space-search-close" @click="closeSearch">
          <AppIcon name="close" size="4" />
        </button>
      </div>
      <template v-else>
        <div class="nav-title"><h2>空间分组</h2></div>
        <div class="nav-actions">
          <div ref="floorShell" class="floor-select-shell">
            <button
              ref="floorTrigger"
              type="button"
              class="floor-picker"
              data-testid="proposal-floor-select"
              :data-floor-id="currentFloorId"
              :disabled="switching"
              :aria-expanded="floorOpen"
              :aria-controls="floorOpen ? floorMenuId : undefined"
              aria-haspopup="listbox"
              @click="toggleFloorMenu"
              @keydown="onFloorTriggerKeydown"
            >
              <span class="floor-label">楼层</span>
              <span class="floor-current">{{ currentFloorName }}</span>
              <AppIcon name="chevronDown" size="3" class="floor-chevron" :class="{ open: floorOpen }" />
            </button>
            <div v-if="floorOpen" :id="floorMenuId" class="floor-menu" role="listbox" aria-label="选择楼层" data-testid="proposal-floor-menu">
              <button
                v-for="(floor, index) in floorChoices"
                :key="floor.floorId"
                type="button"
                class="floor-option"
                :class="{ active: floor.floorId === currentFloorId }"
                role="option"
                :aria-selected="floor.floorId === currentFloorId"
                :data-floor-id="floor.floorId"
                data-testid="proposal-floor-option"
                @click="chooseFloor(floor.floorId)"
                @keydown="onFloorOptionKeydown($event, index)"
              >
                <span>{{ floor.floorName }}</span>
                <span v-if="floor.floorId === currentFloorId" class="floor-option-check" data-testid="proposal-floor-current-check" aria-hidden="true">
                  <AppIcon name="check" size="3.5" />
                </span>
              </button>
            </div>
          </div>
          <button type="button" class="space-search-trigger" aria-label="搜索空间" title="搜索空间" data-testid="proposal-space-search-trigger" :disabled="switching" @click="openSearch">
            <AppIcon name="search" size="4" />
          </button>
        </div>
      </template>
    </div>

    <div v-if="searchOpen" class="space-search-results" data-testid="proposal-space-search-results">
      <p v-if="searchLoading" class="space-search-message">正在读取所有楼层空间…</p>
      <div v-else-if="searchError" class="space-search-message" role="alert">
        <p>{{ searchError }}</p>
        <button type="button" @click="openSearch">重试</button>
      </div>
      <template v-else>
        <p class="space-search-hint">搜索全部楼层，支持空间名称模糊匹配</p>
        <div v-if="!searchQuery.trim()" class="space-search-group-list">
          <section v-for="group in searchGroups" :key="`${group.floorId}:${group.groupName}`" class="space-search-group" data-testid="proposal-space-search-group">
            <div class="space-search-group-head">
              <span class="floor-badge">{{ group.floorName }}</span>
              <strong>{{ group.groupName }}</strong>
              <button
                type="button"
                class="space-search-group-toggle"
                data-testid="proposal-space-search-group-toggle"
                :aria-expanded="isSearchGroupExpanded(group.floorId, group.groupName)"
                :aria-label="`${isSearchGroupExpanded(group.floorId, group.groupName) ? '收起' : '展开'}${group.groupName}`"
                @click="toggleSearchGroup(group.floorId, group.groupName)"
              >
                <AppIcon name="chevronDown" size="3" :class="{ open: isSearchGroupExpanded(group.floorId, group.groupName) }" />
              </button>
            </div>
            <div v-if="isSearchGroupExpanded(group.floorId, group.groupName)" class="space-search-group-spaces">
              <button
                v-for="entry in group.spaces"
                :key="`${entry.floorId}:${entry.zoneId}`"
                type="button"
                class="space-search-entry"
                :class="{ active: isActiveSearchEntry(entry) }"
                data-testid="proposal-space-search-entry"
                :aria-current="isActiveSearchEntry(entry) ? 'true' : undefined"
                :disabled="switching"
                @click="chooseSearchResult(entry)"
              >
                <span>{{ entry.name }}</span>
                <span class="space-search-enter">进入空间 →</span>
              </button>
            </div>
          </section>
        </div>
        <div v-else-if="searchResults.length" class="space-search-result-list">
          <button
            v-for="entry in searchResults"
            :key="`${entry.floorId}:${entry.zoneId}`"
            type="button"
            class="space-search-result"
            :class="{ active: isActiveSearchEntry(entry) }"
            data-testid="proposal-space-search-result"
            :data-floor-id="entry.floorId"
            :data-floor-name="entry.floorName"
            :data-zone-id="entry.zoneId"
            :aria-current="isActiveSearchEntry(entry) ? 'true' : undefined"
            :disabled="switching"
            @click="chooseSearchResult(entry)"
          >
            <span class="floor-badge">{{ entry.floorName }}</span>
            <strong>{{ entry.name }}</strong>
            <span class="space-search-enter">进入空间 →</span>
          </button>
        </div>
        <p v-else class="space-search-message" data-testid="proposal-space-search-empty">没有找到匹配的空间</p>
      </template>
    </div>
    <div v-else class="group-scroll" data-testid="proposal-group-list">
      <div
        v-for="group in groups"
        :key="group.id"
        class="group-block"
        :class="{ active: group.id === activeGroupId }"
        :data-group-id="group.id"
        data-testid="proposal-group"
      >
      <button
        type="button"
        class="group-line"
        :class="{ active: group.id === activeGroupId, collapsed: group.id === activeGroupId && !isExpanded(group.id) }"
        data-testid="proposal-group-item"
        :aria-expanded="isExpanded(group.id)"
        :disabled="switching"
        @click="emit('select-group', group.id)"
      >
        <span class="floor-badge">{{ group.floorLabel }}</span>
        <span class="group-copy">
          <strong>{{ group.name }}</strong>
          <small>{{ group.spaceCount }} 个空间 · {{ group.areaText }} · {{ group.amountText }} · {{ group.moduleCount }} 件商品</small>
        </span>
        <span class="group-state" :class="group.confirmed ? 'confirmed' : 'pending'"><i></i>{{ group.confirmed ? '已确认' : '待确认' }}</span>
        <span class="group-chevron" :class="{ open: isExpanded(group.id) }">▶</span>
      </button>

      <Transition name="group-expand">
        <div v-if="isExpanded(group.id)" class="space-list" data-testid="proposal-group-spaces">
          <button
            v-for="space in group.spaces"
            :key="space.zoneId"
            type="button"
            class="space-item"
            :class="{ active: space.zoneId === activeSpaceId }"
            :data-zone-id="space.zoneId"
            data-testid="proposal-space-item"
            :aria-current="space.zoneId === activeSpaceId ? 'true' : undefined"
            :disabled="switching"
            @click="emit('select-space', group.id, space.zoneId)"
          >
            <span class="space-copy"><strong>{{ space.name }}</strong><small>{{ space.areaText }} · {{ space.moduleCount }} 件商品</small></span>
            <span class="space-side"><em>{{ space.amountText }}</em><i :class="space.status === '已确认' ? 'confirmed' : 'pending'"></i></span>
          </button>
        </div>
      </Transition>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.group-nav-card { display: flex; flex-direction: column; align-self: stretch; contain: size; height: 100%; min-height: 360px; overflow: hidden; border: 1px solid var(--color-line); border-radius: 13px; background: #fcfbfd; }
.group-nav-card.switching { opacity: .65; pointer-events: none; }
.nav-head { position: relative; flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px; border-bottom: 1px solid var(--color-line); }
.nav-title { display: flex; flex: 1; align-items: center; min-width: 0; min-height: 36px; }
.nav-head.search-mode { align-items: stretch; padding: 15px; }
.nav-actions { display: flex; flex: none; align-items: center; justify-content: flex-end; gap: 10px; }
.space-search-head { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 0 8px 0 10px; border: 1px solid var(--color-accent); border-radius: 8px; background: #fff; color: var(--color-accent); }
.space-search-head input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #403932; font: inherit; font-size: 12px; }
.space-search-head input::placeholder { color: #9b929f; }
.space-search-close, .space-search-trigger { display: grid; place-items: center; flex: none; border: 0; color: var(--color-accent-ink); cursor: pointer; }
.space-search-close { width: 26px; height: 30px; background: transparent; }
.space-search-trigger { width: 36px; height: 36px; border: 1px solid #cbb4df; border-radius: 8px !important; background: #f6f0fc; color: #7c3aed; }
.space-search-trigger:hover { background: var(--color-accent-tint); }
.space-search-results { flex: 1; min-height: 0; overflow-x: hidden; overflow-y: auto; padding: 12px; scrollbar-width: thin; scrollbar-color: #c8b5db transparent; }
.space-search-hint { margin: 0 2px 12px; color: #8b8390; font-size: 10px; line-height: 1.6; }
.space-search-result-list { display: flex; flex-direction: column; gap: 8px; }
.space-search-group-list { display: flex; flex-direction: column; gap: 14px; }
.space-search-group { border: 1px solid var(--color-line); border-radius: 8px !important; background: #fff; overflow: hidden; }
.space-search-group-head { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 10px; border-bottom: 1px solid var(--color-line); background: #fbfafc; }
.space-search-group-head strong { font-size: 12px; }
.space-search-group-toggle { display: grid; place-items: center; flex: none; width: 26px; height: 26px; margin-left: auto; border: 1px solid #cbb4df; border-radius: 6px !important; background: #fff; color: #7c3aed; cursor: pointer; }
.space-search-group-toggle svg { transition: transform .16s ease; transform: rotate(-90deg); }
.space-search-group-toggle svg.open { transform: rotate(0deg); }
.space-search-group-spaces { display: flex; flex-direction: column; }
.space-search-entry { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 9px 10px; border: 0; border-top: 1px solid #f0edf3; background: #fff; color: #403932; text-align: left; font: inherit; font-size: 11px; cursor: pointer; }
.space-search-entry:first-of-type { border-top: 0; }
.space-search-entry:hover, .space-search-entry.active { background: var(--color-accent-tint); }
.space-search-entry.active { box-shadow: inset 3px 0 0 var(--color-accent); color: var(--color-accent-ink); font-weight: 700; }
.space-search-result { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; align-items: center; gap: 9px; width: 100%; padding: 11px 10px; border: 1px solid var(--color-line); border-radius: 8px; background: #fff; text-align: left; font: inherit; color: #403932; cursor: pointer; }
.space-search-result:hover, .space-search-result.active { border-color: var(--color-accent-line); background: var(--color-accent-tint); }
.space-search-result.active { box-shadow: inset 3px 0 0 var(--color-accent); }
.space-search-result strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.space-search-enter { color: var(--color-accent-ink); font-size: 9px; white-space: nowrap; }
.space-search-message { margin: 28px 8px; color: #8b8390; text-align: center; font-size: 11px; line-height: 1.8; }
.space-search-message button { margin-top: 8px; padding: 5px 12px; border: 1px solid var(--color-accent-line); border-radius: 6px; background: #fff; color: var(--color-accent-ink); cursor: pointer; }
.group-scroll { display: flex; flex: 1; flex-direction: column; min-height: 0; overflow-x: hidden; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #c8b5db transparent; }
.group-scroll::-webkit-scrollbar { width: 7px; }
.group-scroll::-webkit-scrollbar-track { background: #faf8fc; }
.group-scroll::-webkit-scrollbar-thumb { border: 1px solid #fff; border-radius: 6px; background: #c8b5db; }
.nav-head h2 { margin: 0; color: #29252d; font-size: 18px; font-weight: 700; line-height: 36px; letter-spacing: -.02em; }
.floor-select-shell { position: relative; flex: none; width: 112px; height: 36px; }
.floor-picker { display: flex; align-items: center; box-sizing: border-box; width: 100%; height: 36px; padding: 0 7px 0 10px; border: 1px solid #cbb4df; border-radius: 8px !important; background: #fff; white-space: nowrap; font: inherit; cursor: pointer; }
.floor-label { flex: none; padding-right: 8px; border-right: 1px solid #e7e0eb; color: #817986; font-size: 11px; line-height: 18px; }
.floor-current { flex: 1; min-width: 0; padding-left: 8px; color: #29252d; text-align: left; font-size: 14px; font-weight: 600; }
.floor-chevron { flex: none; color: #5f5765; transition: transform .16s ease; }
.floor-chevron.open { transform: rotate(180deg); }
.floor-menu { position: absolute; z-index: 30; top: calc(100% + 6px); left: 0; box-sizing: border-box; width: 100%; padding: 4px; border: 1px solid #cbb4df; border-radius: 8px !important; background: #fff; }
.floor-option { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 30px; padding: 6px 8px; border: 0; border-radius: 5px !important; background: #fff; color: #403932; text-align: left; font: inherit; font-size: 12px; cursor: pointer; }
.floor-option:hover, .floor-option.active { background: #f3edf8; }
.floor-option.active { color: #642f92; font-weight: 700; }
.floor-option-check { display: inline-flex; color: #7c3aed; }
.group-block { display: block; flex: none; border-bottom: 1px solid var(--color-line); }
.group-block:last-child { border-bottom: 0; }
.group-line { display: grid; flex: none; grid-template-columns: 30px minmax(0, 1fr) auto auto; align-items: center; gap: 8px; width: 100%; padding: 11px 12px; border: 0; background: #fbfafc; text-align: left; font: inherit; color: #5f5765; cursor: pointer; transition: background .16s ease, transform .12s ease, box-shadow .16s ease; }
.group-line:hover { background: var(--color-accent-tint); }
.group-line.active { background: var(--color-accent-tint); box-shadow: inset 3px 0 0 var(--color-accent); }
.group-line.active.collapsed { background: #faf7fd; box-shadow: inset 3px 0 0 var(--color-accent-line); }
.group-line:active, .space-item:active { transform: scale(.995); }
.floor-badge { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; background: var(--color-accent); color: #fff; font-size: 10px; font-weight: 800; }
.group-copy { min-width: 0; }
.group-copy strong { display: block; font-size: 12px; color: #403932; }
.group-copy small { display: block; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9px; color: #8b8390; }
.group-state { display: inline-flex; align-items: center; gap: 4px; font-size: 8px; font-weight: 800; white-space: nowrap; }
.group-state i, .space-side i { width: 7px; height: 7px; border-radius: 50%; }
.group-state.confirmed { color: #438064; }
.group-state.confirmed i, .space-side i.confirmed { background: #65b38b; }
.group-state.pending { color: #a3783d; }
.group-state.pending i, .space-side i.pending { background: #dda94a; }
.group-chevron { color: var(--color-accent-ink); font-size: 9px; transition: transform .18s ease; }
.group-chevron.open { transform: rotate(90deg); }
.space-list { display: flex; flex: none; flex-direction: column; gap: 0; padding: 0; border-top: 1px solid var(--color-accent-line); background: #fff; }
.group-expand-enter-active, .group-expand-leave-active { overflow: hidden; transition: max-height .18s ease, opacity .18s ease; }
.group-expand-enter-from, .group-expand-leave-to { max-height: 0; opacity: 0; }
.group-expand-enter-to, .group-expand-leave-from { max-height: 800px; opacity: 1; }
.space-item { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; width: 100%; padding: 9px 12px; border: 0; border-top: 1px solid #f0edf3; border-radius: 0; background: #fff; text-align: left; font: inherit; color: #6e655d; cursor: pointer; transition: background .16s ease, transform .12s ease, box-shadow .16s ease; }
.space-item:first-child { border-top: 0; }
.space-item:hover, .space-item.active { background: var(--color-accent-tint); }
.space-item.active { box-shadow: inset 3px 0 0 var(--color-accent); }
.space-copy { min-width: 0; }
.space-copy strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: #403932; }
.space-copy small { display: block; margin-top: 3px; font-size: 9px; color: #918894; }
.space-side { display: flex; align-items: center; gap: 6px; }
.space-side em { font-style: normal; font-size: 9px; color: #6e655d; white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .group-expand-enter-active, .group-expand-leave-active { transition: none; }
  .group-chevron, .group-line, .space-item { transition: none; }
}

@media (max-width: 768px) {
  .group-nav-card { height: auto; }
  .group-scroll { overflow: visible; }
}

@media (max-width: 1100px) {
  .nav-head:not(.search-mode) { align-items: center; flex-direction: row; }
  .nav-actions { width: auto; justify-content: flex-end; }
}
</style>
