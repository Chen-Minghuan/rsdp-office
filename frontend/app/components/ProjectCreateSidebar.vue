<script setup lang="ts">
const emit = defineEmits<{ hide: [] }>()
const {
  authEnabled,
  projectName,
  customerRequirements,
  floorNames,
  floorInput,
  leader,
  collaborators,
  submitting,
  error,
  addFloors,
  removeFloor,
  submit,
} = useProjectCreateForm()

// 仅用于创建栏展示，故意不进入共享提交参数、Pinia 或 API。
const projectAddress = ref('')
const leaderContact = ref('')
</script>

<template>
  <aside id="project-create-sidebar" class="flex min-h-0 flex-col border border-[#ececf0] bg-white text-[#242424]" aria-label="新建项目" data-testid="project-create-sidebar">
    <form class="flex min-h-0 flex-1 flex-col" @submit.prevent="submit">
      <header class="flex flex-none items-start gap-3 border-b border-[#ececf0] px-5 py-5">
        <span class="mt-1 h-6 w-1.5 flex-none rounded-full bg-[#693299]" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <h2 class="text-lg font-semibold leading-6">新建项目</h2>
          <p class="mt-1 text-xs leading-5 text-muted">先规划项目与楼层，进入楼层后再分别上传设计图。</p>
        </div>
        <button type="button" class="ml-auto inline-flex flex-none items-center gap-1 rounded-lg bg-[#693299] px-2 py-1.5 text-xs font-semibold text-white hover:bg-[#55277e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label="隐藏新建项目侧栏" aria-controls="project-create-sidebar" data-testid="project-create-sidebar-hide" @click="emit('hide')">
          <AppIcon name="arrowRight" size="3.5" />
          隐藏
        </button>
      </header>

      <div class="grid gap-5 px-5 py-5 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
        <label class="grid gap-2 text-sm font-semibold">项目名称 <span class="text-xs font-normal text-muted">必填</span>
          <input v-model="projectName" maxlength="100" class="rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-[#242424] outline-none focus:border-[#693299]" placeholder="例如：深圳 XX 集团总部办公">
        </label>
        <label class="grid gap-2 text-sm font-semibold">项目地址
          <input v-model="projectAddress" maxlength="200" class="rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-[#242424] outline-none focus:border-[#693299]" placeholder="请输入项目地址">
        </label>

        <div>
          <ProjectMemberEditor v-model:leader="leader" v-model:collaborators="collaborators" :leader-optional="!authEnabled">
            <template #after-leader>
              <label class="grid gap-2 text-sm font-semibold">负责人联系方式
                <input v-model="leaderContact" type="tel" maxlength="50" class="rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-normal text-[#242424] outline-none focus:border-[#693299]" placeholder="请输入负责人联系方式">
              </label>
            </template>
          </ProjectMemberEditor>
          <p v-if="authEnabled" class="mt-2 text-xs text-muted">项目创建后，在「编辑 → 项目成员」中为成员勾选权限。</p>
        </div>

        <label class="grid gap-2 text-sm font-semibold">客户需求 <span class="text-xs font-normal text-muted">全流程备注，可在过程中修改</span>
          <textarea v-model="customerRequirements" maxlength="4000" rows="4" class="resize-none rounded-xl border border-line bg-white px-4 py-3 text-sm font-normal leading-6 text-[#242424] outline-none focus:border-[#693299]" placeholder="记录客户偏好、工位数量、预算或其他需要持续提醒的事项" />
        </label>

        <section class="grid gap-3">
          <div><h3 class="text-sm font-semibold">楼层规划</h3><p class="mt-1 text-xs leading-5 text-muted">支持 1F、B1F 等名称；连续楼层可输入 7~9F，多个楼层用逗号分隔。</p></div>
          <div class="flex gap-2">
            <input v-model="floorInput" class="min-w-0 flex-1 rounded-xl border border-line bg-white px-4 py-2.5 text-sm text-[#242424] outline-none focus:border-[#693299]" placeholder="例如：1F, 2F, 7~9F, 11F" @keydown.enter.prevent="addFloors">
            <button type="button" class="shrink-0 rounded-xl border border-line px-3 text-sm font-semibold hover:bg-cream" @click="addFloors">添加楼层</button>
          </div>
          <div class="flex flex-wrap gap-2 rounded-xl bg-bg p-3">
            <span v-for="(floor, index) in floorNames" :key="floor" class="inline-flex items-center gap-1 rounded-lg border border-line bg-white py-1.5 pl-3 pr-1.5 text-xs font-semibold">
              {{ floor }}<button type="button" class="rounded p-1 text-muted hover:bg-cream hover:text-ink" :disabled="floorNames.length === 1" :aria-label="`移除楼层 ${floor}`" @click="removeFloor(index)"><AppIcon name="close" size="3" /></button>
            </span>
          </div>
        </section>
        <p v-if="error" role="alert" class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{{ error }}</p>
      </div>

      <footer class="flex flex-none justify-end border-t border-[#ececf0] bg-white px-5 py-4">
        <button type="submit" class="rounded-lg bg-[#693299] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#55277e] disabled:opacity-50" :disabled="submitting">{{ submitting ? '创建中…' : '创建项目' }}</button>
      </footer>
    </form>
  </aside>
</template>
