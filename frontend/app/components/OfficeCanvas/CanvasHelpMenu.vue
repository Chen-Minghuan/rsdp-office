<script setup lang="ts">
// SE-R11：快捷键说明与帮助入口打开真实内容（说明、教学、反馈指引）。
type HelpPanelKey = 'shortcuts' | 'help-center' | 'tutorial' | 'feedback'
const open = ref(false)
const active = ref<HelpPanelKey | null>(null)
const button = ref<HTMLButtonElement | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const dialog = ref<HTMLElement | null>(null)
const copyStatus = ref('')
const items: Array<{ key: HelpPanelKey; label: string }> = [
  { key: 'shortcuts', label: '快捷键' },
  { key: 'help-center', label: '帮助中心' },
  { key: 'tutorial', label: '新手教程' },
  { key: 'feedback', label: '提交反馈' },
]
const shortcuts = [
  ['Ctrl + Z', '撤销上一步画布编辑（家具移动/旋转/阵列、删除或标注修改等）'],
  ['Ctrl + Y', '恢复被撤销的画布编辑'],
  ['空格 + 左键拖动 / 中键拖动', '临时平移画布；平移不改变物理尺寸与家具位置'],
  ['滚轮', '以光标为中心缩放画布；视图缩放不改变设计几何'],
  ['空格', '旋转选中的家具或门扇 90°；放置家具时旋转待放模块'],
  ['Shift + 左键', '加选 / 取消选中家具、设施、通道或建筑标注'],
  ['Ctrl / Cmd + C', '复制选中的家具、设施、柱体或通道'],
  ['Ctrl / Cmd + V', '粘贴已复制的对象'],
  ['Delete / Backspace', '删除选中的家具、设施、通道或建筑标注'],
  ['Esc', '取消当前绘制 / 放置 / 预览 / 选中；关闭菜单与弹窗'],
  ['V / H / R / A', '切换选择 / 拖动 / 区域 / 箭头工具（全层画布）'],
]
const shortcutTools = [
  { order: '1', tool: '返回项目台 / 进入房间', applies: '整层画布与房间画布切换', condition: '只读巡查时仅可查看' },
  { order: '2', tool: '尺寸校准', applies: '已上传底图的整层画布', condition: '只读隐藏；未校准空间可操作' },
  { order: '3', tool: '新建房间', applies: '整层画布空白区域', condition: '校准中禁用；只读隐藏' },
  { order: '4', tool: '编辑轮廓', applies: '已选中空间', condition: '校准中禁用；只读隐藏' },
  { order: '5', tool: '合并空间 / 拆分空间', applies: '整层至少 2 个空间', condition: '不足 2 个空间时置灰；只读隐藏' },
  { order: '6', tool: '剔除区域', applies: '整层已有空间', condition: '无空间时置灰；只读隐藏' },
  { order: '7', tool: '泡泡标注 / 建筑标注 / 设施标注 / 通道标注', applies: '当前房间画布', condition: '房间锁定或标注锁定时置灰；只读隐藏' },
  { order: '8', tool: '阵列', applies: '当前房间选中的家具（至少 1 件）', condition: '只读或房间锁定时不可用；预览与提交结果一致且可撤销' },
  { order: '9', tool: '镜像 / 旋转 / 笔刷', applies: '镜像与旋转用于选中家具或门；笔刷尚未开放', condition: '未选中可操作对象时镜像/旋转置灰；笔刷始终置灰' },
  { order: '10', tool: '选择 / 拖动 / 测距', applies: '整层画布与当前房间画布', condition: '只读可查看与测距，不可修改几何' },
]
const tutorialSteps = [
  '进入空间：在项目总览选中楼层后进入空间编辑；点击「进入房间」可在单房间设计画布中布置家具，左上「退出房间」返回整层画布。',
  '布置家具：在右侧家具图例选择模块，在画布点击放置；选中家具后可拖动、旋转（空格或旋转按钮）、镜像、复制、删除，或通过底部家具栏与侧栏调整。',
  '阵列复制：选中一件或多件家具，点选中操作条里的「阵列」，设置列数、行数及横纵向间距（打开面板即实时显示虚线副本）；点「应用阵列」后，职员直线桌、L桌、Y桌、四人桌、对桌等职员桌系列每排独立成组、每排首件为主桌、同排其余为续桌，其他家具保持无主续，可用 Ctrl+Z 撤销。',
  '标注与测距：工具栏提供泡泡标注、建筑标注、设施标注、通道标注；选择/拖动/测距工具条可切换指针模式，测距优先点击对象或墙边再点第二点，Esc 退出。',
  '保存与撤销：画布编辑会自动进入历史并保存；按 Ctrl+Z 撤销、Ctrl+Y 恢复；缩放与平移只改变视图，不改变物理尺寸或家具位置。',
]
function closeOnBlur(event: FocusEvent) {
  const group = event.currentTarget as HTMLElement
  if (open.value && !(event.relatedTarget instanceof Node && group.contains(event.relatedTarget))) open.value = false
}
function closeOnEscape(event: KeyboardEvent) {
  if (!open.value) return
  event.stopPropagation()
  open.value = false
  button.value?.focus()
}
function pick(key: HelpPanelKey) {
  open.value = false
  active.value = key
  copyStatus.value = ''
  nextTick(() => closeButton.value?.focus())
}
function closeDialog() {
  active.value = null
  copyStatus.value = ''
  nextTick(() => button.value?.focus())
}
function onGlobalKey(event: KeyboardEvent) {
  if (!active.value) return
  event.stopPropagation()
  if (event.key === 'Tab') {
    const controls = Array.from(dialog.value?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex="0"]') ?? [])
    if (!controls.length) return
    event.preventDefault()
    const index = controls.indexOf(document.activeElement as HTMLElement)
    controls[index < 0 ? (event.shiftKey ? controls.length - 1 : 0)
      : (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus()
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    closeDialog()
  }
}
function dialogTitle(key: HelpPanelKey | null) {
  return key === 'shortcuts' ? '快捷键说明' : key === 'help-center' ? '帮助中心' : key === 'tutorial' ? '新手教程' : '提交反馈'
}
async function copyFeedbackGuide() {
  const text = '请描述问题现象、复现步骤、所在项目/楼层/房间，并附上截图或当前页面链接，发送给项目管理员。'
  try {
    await navigator.clipboard.writeText(text)
    copyStatus.value = '已复制反馈模板'
  } catch {
    copyStatus.value = '请直接复制上方内容发送给项目管理员'
  }
}
onMounted(() => window.addEventListener('keydown', onGlobalKey, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey, true))
</script>

<template>
  <div class="canvas-help" @focusout="closeOnBlur" @keydown.esc="closeOnEscape">
    <button ref="button" type="button" class="canvas-help-trigger" :class="{ open }" aria-label="帮助" title="帮助"
      :aria-expanded="open" data-testid="canvas-help-button" @click="open = !open">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M9.2 9.2a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1-1.4 2" /><path d="M12 17.2h.01" /></svg>
    </button>
    <div v-if="open" class="canvas-help-panel" data-testid="canvas-help-menu">
      <button v-for="item in items" :key="item.key" type="button" class="item" :data-testid="'help-' + item.key" @click="pick(item.key)">
        <svg v-if="item.key === 'shortcuts'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" /></svg>
        <svg v-else-if="item.key === 'help-center'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9.3 9.3a2.8 2.8 0 1 1 4 2.5c-.8.4-1.3.9-1.3 1.9M12 17h.01" /></svg>
        <svg v-else-if="item.key === 'tutorial'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M10 8.5L15.5 12L10 15.5Z" fill="currentColor" /></svg>
        <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" /><path d="M8 9h5M8 13h3" /><path d="M18.5 3.5l2 2L14 12l-3 1 1-3Z" /></svg>
        <span>{{ item.label }}</span>
      </button>
    </div>
    <Teleport to="body">
      <div v-if="active" class="canvas-help-backdrop" data-testid="help-dialog-backdrop" @pointerdown.self="closeDialog">
        <section ref="dialog" class="canvas-help-dialog" role="dialog" aria-modal="true" :aria-label="dialogTitle(active)" :data-help-panel="active" data-testid="help-dialog" @pointerdown.stop>
          <header class="dialog-head">
            <strong>{{ dialogTitle(active) }}</strong>
            <button ref="closeButton" type="button" class="dialog-close" aria-label="关闭帮助" data-testid="help-dialog-close" @click="closeDialog">×</button>
          </header>
          <div v-if="active === 'shortcuts'" class="dialog-body" data-testid="help-shortcuts-content">
            <table class="shortcut-table">
              <thead><tr><th>快捷键 / 鼠标</th><th>作用</th></tr></thead>
              <tbody>
                <tr v-for="row in shortcuts" :key="row[0]"><td><kbd>{{ row[0] }}</kbd></td><td>{{ row[1] }}</td></tr>
              </tbody>
            </table>
          </div>
          <div v-else-if="active === 'help-center'" class="dialog-body" data-testid="help-center-content">
            <p class="dialog-note">工具栏统一按「整层操作 → 房间标注 → 变换与帮助」分组；每个工具的适用对象和不可用条件如下。</p>
            <table class="tool-table">
              <thead><tr><th>顺序</th><th>工具</th><th>适用对象</th><th>可用条件 / 置灰条件</th></tr></thead>
              <tbody>
                <tr v-for="row in shortcutTools" :key="row.order"><td>{{ row.order }}</td><td>{{ row.tool }}</td><td>{{ row.applies }}</td><td>{{ row.condition }}</td></tr>
              </tbody>
            </table>
          </div>
          <div v-else-if="active === 'tutorial'" class="dialog-body" data-testid="help-tutorial-content">
            <ol class="tutorial-list">
              <li v-for="(step, index) in tutorialSteps" :key="index">{{ step }}</li>
            </ol>
          </div>
          <div v-else class="dialog-body" data-testid="help-feedback-content">
            <p>遇到问题请记录以下内容，便于快速定位：</p>
            <ol class="tutorial-list">
              <li>问题现象与期望结果</li>
              <li>复现步骤，以及所在项目 / 楼层 / 房间</li>
              <li>当前页面截图或浏览器控制台报错</li>
            </ol>
            <p class="dialog-note">请将以上信息发送给项目管理员或团队群，我们会记录并跟进。</p>
            <button type="button" class="copy-guide" data-testid="feedback-copy-guide" @click="copyFeedbackGuide">复制反馈模板</button>
            <p v-if="copyStatus" class="copy-status" role="status">{{ copyStatus }}</p>
          </div>
        </section>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.canvas-help { position: relative; flex: none; }
.canvas-help-trigger { display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: transparent; color: #1a1a1a; }
.canvas-help-trigger:hover, .canvas-help-trigger.open { background: var(--color-accent-tint); }
.canvas-help-panel { position: absolute; top: calc(100% + 6px); right: 0; z-index: 40; width: 200px; padding: 6px 0; border: 1px solid var(--color-line); background: #f5f6f8; box-shadow: 0 4px 14px rgb(0 0 0 / 8%); }
.item { display: flex; align-items: center; gap: 12px; width: 100%; height: 44px; padding: 0 18px; border: 0; background: transparent; color: #1a1a1a; font-size: 15px; text-align: left; }
.item:hover { background: var(--color-accent-tint); }
.canvas-help-backdrop { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; background: rgb(15 23 42 / 35%); padding: 24px; }
.canvas-help-dialog { display: flex; flex-direction: column; width: min(760px, 100%); max-height: min(80vh, 720px); border: 1px solid var(--color-line); background: #fff; box-shadow: 0 18px 48px rgb(0 0 0 / 18%); color: #3f3a35; font-size: 13px; line-height: 1.55; }
.dialog-head { display: flex; align-items: center; justify-content: space-between; flex: none; padding: 12px 16px; border-bottom: 1px solid var(--color-line); font-size: 15px; }
.dialog-close { width: 28px; height: 28px; border: 0; background: transparent; font-size: 22px; line-height: 1; color: #6b655e; cursor: pointer; }
.dialog-close:hover { background: var(--color-accent-tint); color: #1f2937; }
.dialog-body { min-height: 0; overflow: auto; padding: 14px 16px 18px; }
.dialog-note { margin: 0 0 10px; color: #6b655e; font-size: 12px; }
.shortcut-table, .tool-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.shortcut-table th, .shortcut-table td, .tool-table th, .tool-table td { border: 1px solid var(--color-line); padding: 7px 8px; text-align: left; vertical-align: top; }
.shortcut-table th, .tool-table th { background: #f5f6f8; font-weight: 600; }
kbd { display: inline-block; padding: 1px 6px; border: 1px solid #cfd2d8; border-bottom-width: 2px; background: #f8f9fb; font-family: inherit; font-size: 11px; white-space: nowrap; }
.tutorial-list { margin: 0; padding-left: 20px; display: grid; gap: 8px; font-size: 12px; }
.copy-guide { margin-top: 10px; padding: 6px 12px; border: 1px solid var(--color-line); background: #fff; color: #1f2937; font-size: 12px; cursor: pointer; }
.copy-guide:hover { background: var(--color-accent-tint); }
.copy-status { margin: 6px 0 0; color: #4d713d; font-size: 11px; }
</style>
