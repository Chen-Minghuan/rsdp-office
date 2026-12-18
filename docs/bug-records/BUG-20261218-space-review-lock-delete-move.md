# BUG-20261218 空间编辑锁定删除与选择模式移动

## 现象

1. 房间锁定后，右侧空间列表的批量删除仍能删掉锁定房间；批量勾选也能把锁定房间勾上。
2. 空间编辑（选择模式）下，房间模块无法拖动移动——用户预期只能禁缩放、不能禁移动。

用户反馈原话：「锁定了的情况下还是能删除房间」「锁定也没拦住键盘 Delete」「在空间编辑的时候就应该允许移动房间模块，只是不允许缩放」。

## 根因

### 锁定删除：`hxy/room-context-actions` 合入时遗漏批量删除入口守卫

`1e514785`（feat: 完善房间右键操作与职员桌扩展）引入了 `zone.locked` 锁定，并在 `SpaceReview.vue` 的 `deleteSpace`（键盘 Delete 路径）与 store 层 `deleteObject` / `deleteZones` / `updateObject` 加了锁定守卫。但右侧 `ReviewRoomList.vue` 的批量删除入口只给「重命名」加了守卫，批量勾选与批量删除没有同步加：

- `toggleZoneChecked` 直接改写 `checkedZoneIds`，锁定房间可被勾选；
- `deleteCheckedSpaces` 直接 `emit('deleteMany', ids)`，锁定房间可随勾选一起删除；
- `selectAllZones` / `selectZonesByStatus` 也会把锁定房间纳入全选/按状态选择。

因此锁定只拦住了单删（键盘 Delete）和右键菜单编辑，漏掉了批量删除这一整条入口——这正是「锁定还是能删除房间」的直接来源。

### 键盘 Delete：已有守卫，本次仅补回归用例

`deleteSpace` 的锁定守卫在 `1e514785` 已存在（`SpaceReview.vue` 中 `if (zone?.locked) { notify(...); return }`），本分支未改动它。e2e 新增键盘 Delete 用例确认该路径确实被拦截并提示「已锁定，请先解锁后再删除」。

### 选择模式不能移动：`SpatialCanvas` 选择模式不触发拖动

`SpatialCanvas.onPointerDown` 在选择模式下只 `emit('selectSpace', spaceId)`，不 `emit('transformStart', ..., 'move', ...)`，导致 `SpaceReview.startTransform` 从不执行，房间无法整间拖动；缩放热区（selection-frame）此前已移除，所以「禁缩放」是生效的，但移动也被一并禁掉了。

### 房间锁定进入后工具栏工具消失：`readOnly` 与房间锁定混用

`canvas.vue` 把 `:read-only="canvasReadOnly || designZoneLocked"` 传给工具栏，将「巡查只读（auditView）」和「房间锁定（zone.locked）」混成一个布尔。`CanvasToolbar.designToolStates` 的只读分支会隐藏镜像/旋转并跳过标注工具（`return states` 前不设置标注 key），于是锁定房间进入后顶部工具栏的镜像、旋转和四类标注工具直接消失。正确语义应是：巡查只读隐藏入口，房间锁定则保持工具可见但禁用。

### 标注锁定函数级守卫缺失（问题 2）

标注写入函数只依赖「锁定时 `watch` 清空选中 → 操作条消失」间接兜底，函数本体没有 `annotationLocked` 判断。删通道/约束/布置区/设施、旋转/镜像门洞、数值改标注、复制通道/柱体等入口一旦将来有路径不清空选中就会绕过。

## 修复

- `ReviewRoomList.vue`：
  - `toggleZoneChecked` 对锁定房间 `emit('locked', zoneId)` 并 return，不加入勾选；
  - `selectAllZones` / `selectZonesByStatus` 过滤 `!zone.locked`；
  - `deleteCheckedSpaces` 先检查勾选集中是否有锁定房间，有则 `emit('locked')` 拦截，不删除；
  - 新增 `watch`：`zones` 中锁定集合变化时，把锁定房间立即移出 `checkedZoneIds`，防止锁定后残留勾选；
  - 批量勾选 `checkbox` 改为「视觉禁用」但不 `:disabled`，锁定房间点击仍提示；`@change` 中对锁定房间恢复原生勾选状态，`isChecked` 与实际选择一致，且不破坏 Playwright `.check()`。
- `SpatialCanvas.vue`：选择模式 `onPointerDown` 追加 `emit('transformStart', spaceId, 'move', svgToPoint(screen))`，整间拖动移动生效；顶点/边/轮廓编辑仍需显式进入编辑模式，缩放热区仍不渲染。
- `RoomActionMenu.vue`：锁定图标改为「状态语义」——未锁定显示开锁图标、已锁定显示闭合锁图标，与 `SpaceToolbar` 的标注锁定一致（原实现相反，未锁定误显示闭合锁）。
- `canvas.vue` / `CanvasToolbar.vue`：拆分 `read-only`（巡查只读）与 `locked`（房间锁定）。房间锁定时顶部工具栏的标注/镜像/旋转工具保持可见但禁用，提示「已锁定，请先解锁」；`can-mirror` / `can-rotate` 同步纳入 `designZoneLocked`。
- `CanvasBoard.vue`：12 处标注写入函数（删通道/约束/布置区/设施、旋转/镜像门洞、数值改标注/通道、复制通道、改布置区/设施属性等）入口统一加 `annotationInteractionBlocked()`，Ctrl+C 复制柱体加 `!annotationLocked`，不再依赖「锁定时清空选中」间接兜底。

## 验证

- `pnpm build` 通过（14.3s）。
- `pnpm e2e:room-context-actions` 通过，新增/覆盖断言：
  - 选择模式拖动会移动房间轮廓、不渲染 `selection-frame`、标签不打开属性编辑、撤销可恢复；
  - 锁定房间键盘 Delete 被拦截并提示「已锁定，请先解锁后再删除」，房间保留；
  - 锁定房间不可批量勾选（`batch-check-TARGET` 点击后仍 `isChecked === false`），批量删除只删除未锁定房间并保留锁定房间；
  - 锁定房间进入后，顶部工具栏的标注/旋转/镜像工具保持可见且禁用（新增断言）。
- 回归范围：右键菜单、选择只读、整组粘贴、报价原子失败/成功、撤销重做、锁定与窄视口。
- `pnpm e2e:batch-delete` 通过（批量删除回归，覆盖版本冲突、选品写入失败、共享行归属与拆分、选品校验、撤销重做和刷新），确认 `checkbox` 改为 `@change` 恢复原生切换后未破坏既有批量勾选（Playwright `.check()` 兼容）。

真实账号、真实后端与人工业务验收待执行。以上改动已随 PR #121 合并。

## PR #121 合并后修复

- 锁定标注后，隐藏泡泡图列表仍可查看名称和状态。改名、设主、启用、显隐、删除和快捷编辑受锁定限制，画布写入入口也检查当前房间的会话锁。
- 撤销与恢复应用快照前，比较当前房间的建筑、泡泡图、设施和通道标注。会改变标注的历史操作会禁用按钮并被快捷键和画布状态拦截，画布修订与历史栈保持原值。纯家具及报价历史仍可正常应用。
- 批量选择的「全选」和「清空」共用未锁定的房间列表。有锁定房间时，选满可选房间后仍能一键清空。
- 前端生产构建、`test:layout-regions`（24 组）、`e2e:layout-regions`、`e2e:room-context-actions`、`e2e:batch-delete`、`e2e:channel-copy`、`e2e:workflows` 和 `git diff --check` 通过。三项新增场景在合并基线分别复现。`e2e:multi-furniture` 在合并基线与修复版均停在第 65 行「拖动」文案断言。浏览器回归使用模拟 API。
- 同步含 PR #122 的主线后重跑前端构建与上述模拟浏览器回归，并通过决策卡、需求录入专项。房间移动用例在退出房间后先适配全层视图，再按屏幕坐标拖动。
