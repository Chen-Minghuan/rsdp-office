<script setup lang="ts">
const emit = defineEmits<{ hide: [] }>()
const {
  authEnabled,
  projectName,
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
} = useProjectCreateForm()
</script>

<template>
  <aside id="project-create-sidebar" class="flex min-h-0 flex-col border border-[#ececf0] bg-white text-[#242424]" aria-label="新建项目" data-testid="project-create-sidebar">
    <form class="flex min-h-0 flex-1 flex-col" @submit.prevent="submit">
      <header class="flex flex-none items-center gap-3 border-b border-[#ececf0] px-5 py-4">
        <span class="h-6 w-1.5 flex-none rounded-full bg-[#693299]" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <h2 class="truncate text-lg font-semibold leading-6">新建项目</h2>
        </div>
        <button type="button" class="ml-auto inline-flex flex-none items-center gap-1 rounded-lg bg-[#693299] px-2 py-1.5 text-xs font-semibold text-white hover:bg-[#55277e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label="隐藏新建项目侧栏" aria-controls="project-create-sidebar" data-testid="project-create-sidebar-hide" @click="emit('hide')">
          <AppIcon name="arrowRight" size="3.5" />
          隐藏
        </button>
      </header>

      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
        <label class="grid min-w-0 gap-2 text-sm font-semibold">项目名称 <span class="text-xs font-normal text-muted"></span>
          <input v-model="projectName" maxlength="100" autocomplete="off" class="w-full min-w-0 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-[#242424] outline-none focus:border-[#693299]" placeholder="例如：深圳 XX 集团总部办公">
        </label>

        <div class="min-w-0 border-t border-[#ececf0] pt-5">
          <ProjectMemberEditor v-model:leader="leader" v-model:collaborators="collaborators" :leader-optional="!authEnabled"
            :leader-disabled="submitting || createsAsLeader" :can-add="!submitting" :can-remove="!submitting"
            @assignment="assignment = $event" />
        </div>

        <section class="grid min-w-0 gap-3 border-t border-[#ececf0] pt-5" aria-label="楼层规划">
          <div class="flex items-stretch gap-2">
            <input v-model="floorInput" autocomplete="off" class="min-w-0 flex-1 rounded-xl border border-line bg-white px-4 py-2.5 text-sm text-[#242424] outline-none focus:border-[#693299]" placeholder="例如：1F, 2F, 7~9F, 11F" aria-label="输入楼层" @keydown.enter.prevent="addFloors">
            <button type="button" class="shrink-0 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-cream" @click="addFloors">添加楼层</button>
          </div>
          <div class="flex min-h-12 flex-wrap items-center gap-2 rounded-xl bg-bg p-3">
            <span v-for="(floor, index) in floorNames" :key="floor" class="inline-flex items-center gap-1 rounded-lg border border-line bg-white py-1.5 pl-3 pr-1.5 text-xs font-semibold">
              {{ floor }}<button type="button" class="rounded p-1 text-muted hover:bg-cream hover:text-ink disabled:cursor-not-allowed disabled:opacity-40" :disabled="floorNames.length === 1" :aria-label="`移除楼层 ${floor}`" @click="removeFloor(index)"><AppIcon name="close" size="3" /></button>
            </span>
          </div>
        </section>
      </div>

      <footer class="flex flex-none flex-col gap-3 border-t border-[#ececf0] bg-white px-5 py-4">
        <p v-if="error" role="alert" class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{{ error }}</p>
        <div class="flex justify-end">
          <button type="submit" class="min-w-28 rounded-lg bg-[#693299] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#55277e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50" :disabled="submitting">{{ submitting ? '创建中…' : '创建项目' }}</button>
        </div>
      </footer>
    </form>
  </aside>
</template>
