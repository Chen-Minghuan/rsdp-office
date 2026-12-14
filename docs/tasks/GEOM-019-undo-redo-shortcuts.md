# GEOM-019 撤销 / 恢复键盘快捷键

日期：2026-12-04，更新 2026-12-07。
状态：已实现；模拟 API 的 UI 回归通过，真实后端联调与独立 lint/typecheck 未执行。

## 背景

空间核对和产品选型画布已有「撤销」「恢复」按钮，但只能点击。本轮为两处画布补充 Ctrl+Z / Ctrl+Y 快捷键，并让按钮提示直接显示快捷键，减少鼠标往返。

## 行为

- `Ctrl+Z` 撤销，`Ctrl+Y` 恢复；带 Meta、Alt 或 Shift 的组合键不拦截（Ctrl+Shift+Z 仍交给浏览器/其他处理）。
- 与按钮同条件：对应历史栈为空时不响应，也不调用 `preventDefault`；历史由 `office` store 的 `undoStack` / `redoStack` 提供。
- 输入态不拦截：`input`、`textarea`、`select`、`contenteditable`、`textbox`、`combobox`、`spinbutton` 内保留原生文本撤销。
- 已处理的事件（`defaultPrevented`）不重复撤销。
- 设计画布：家具尺寸弹层是例外，见下文「2026-12-07 尺寸弹窗内快捷键」；其他弹层（`aria-modal`）、3D 白模预览打开时，以及工具栏位于 `inert` 忙碌容器内（方案保存等）时不响应。
- 设计画布拖动对象（平移画布除外）期间，撤销/恢复按钮与快捷键一起停用，松开指针提交后恢复；避免历史快照替换拖动中的对象引用。
- 空间核对：弹层打开时不响应；描点、画区期间沿用 `undoDisabled` / `redoDisabled`，快捷键与按钮一起停用。

## 代码

- `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`：窗口级 `keydown` 监听，触发既有 `undo` / `redo` emit；按钮 `title` 改为「Ctrl+Z 撤销」「Ctrl+Y 恢复」；`inert` 守卫使用工具栏根元素；`objectDragging` 与快捷键共用 `historyBlocked`。
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`：拖动非平移对象时发出 `dragChange`；`frontend/app/pages/canvas.vue` 将其透传为工具栏的 `objectDragging`。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：在既有 `traceKey` 中处理 Ctrl+Z / Ctrl+Y，复用 `undoDisabled` / `redoDisabled`；新增 `aria-modal` 守卫，避免模板等弹层打开时操作底层空间；按钮 `title` 同步快捷键。
- `frontend/app/components/OfficeCanvas/CanvasFurnitureSizeDialog.vue`：尺寸弹层打开时在自身窗口级 `keydown` 中处理 Delete/Backspace、Ctrl+Z / Ctrl+Y；按实时 `store.objects` 同步宽深与「当前占地」，输入框、替换子表单与其他模态弹层不拦截；批量删除走 `deleteFurnitureGroup`，对象被历史移除时静默关闭。
- `frontend/app/pages/canvas.vue`：尺寸弹层的 `deleted` 事件改为 id 数组，并新增 `dismissed` 事件，统一清理选中与弹层状态。
- `frontend/scripts/e2e-delete-modules.mjs`：设计画布快捷键触发、禁用态、Ctrl+Shift+Z 屏蔽、尺寸弹层内 Ctrl+Z / Ctrl+Y / Backspace、`inert` 忙碌态不消费历史、拖动期间按钮/快捷键停用及松手恢复。
- `frontend/scripts/e2e-space-review.mjs`：空间核对按钮提示、禁用态、Ctrl+Z / Ctrl+Y、组合键与输入框焦点保留文本撤销、模板弹层打开时不操作底层空间。

## 验证（2026-12-04 本机）

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| `pnpm build` | 通过 | Nuxt 生产构建；仍有既有的重复自动导入与大 chunk 警告 |
| `pnpm e2e:space-review` | 通过 | 隔离预览服务 + 模拟 API；快捷键、按钮提示、历史为空、描点/画区禁用及既有空间编辑回归；模板弹层守卫当时未单独覆盖，2026-12-07 已补充 |
| `pnpm e2e:delete-modules` | 通过 | 模拟 API；Ctrl+Z 撤销删除并恢复服务端购物车、Ctrl+Y 恢复、Ctrl+Shift+Z 不触发、尺寸弹层打开时不消费历史 |
| `pnpm e2e:workflows` | 通过 | 本机 3001 前端服务，拦截 API；完整工作流模拟回归 |
| `MOCK_API=1 pnpm e2e:smoke` | 通过 | 本机 3001 前端服务，隔离接口；上传、总览、进入设计、排版、方案与改数量流程 |
| `git diff --check` | 通过 | 本次改动空白检查 |

未执行：真实 Office 后端/数据库联调、真实浏览器人工验收、独立 lint/typecheck 与统一 CI（项目当前未配置后两者）。浏览器用例均拦截 API，不能替代真实业务验收。

## 2026-12-07 拖动对象期间禁用历史操作

设计画布拖动家具、建筑标注等对象时，`CanvasBoard` 通过 `dragChange` 通知页面；`CanvasToolbar` 的 `historyBlocked` 同时禁用撤销/恢复按钮和 Ctrl+Z / Ctrl+Y。平移画布不触发该守卫，松手提交后按钮与快捷键恢复。补充用例后，模板弹层与 `inert` 忙碌态两个守卫也有独立浏览器覆盖。

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| `pnpm build` | 通过 | Nuxt 生产构建；仍有既有的重复自动导入与大 chunk 警告 |
| `pnpm e2e:space-review` | 通过 | 隔离预览服务 + 模拟 API；新增模板弹层打开时 Ctrl+Z / Ctrl+Y 不改动底层空间，既有快捷键与几何回归通过 |
| `pnpm e2e:delete-modules` | 通过 | 模拟 API；新增拖动期间按钮禁用、快捷键不消费历史、松手恢复，以及 `inert` 忙碌态不消费恢复历史 |
| `pnpm e2e:workflows` | 通过 | 本机 3001 前端服务，拦截 API；完整工作流模拟回归 |
| `MOCK_API=1 pnpm e2e:smoke` | 通过 | 本机 3001 前端服务，隔离接口；上传、总览、进入设计、排版、方案与改数量流程 |
| `pnpm e2e:multi-furniture` | 通过 | 模拟 API；多选、整组移动、旋转、镜像、撤销恢复回归 |
| `pnpm e2e:preview-drag` | 失败（既有） | 第 326 行等待 `tab-style-recommendation` 超时；将本轮四个改动源文件临时还原为 `main` 版本后同样复现，与本轮快捷键/拖动守卫无关，未在本轮修复 |
| `git diff --check` | 通过 | 本次改动空白检查 |

未单独覆盖：3D 白模预览打开时的快捷键守卫（复用工具栏的 `[data-testid="white-model-preview"]` 判断）；拖动用例覆盖家具拖动，通道/区域等其它拖动沿用同一 `drag` 状态。


## 2026-12-07 合并复核

- 空间核对的按钮和 Ctrl+Z / Ctrl+Y 共用现有编辑清理逻辑。拖动轮廓期间统一禁用，提交或取消后恢复。用例覆盖拖动中两个历史栈与修订号保持原样，以及撤销补点后清除顶点选中状态。
- 两处画布也识别通过 `showModal()` 打开的原生对话框。家具删除专项验证模态对话框打开时不会恢复已删对象或消费撤销历史。
- 前端构建、空间核对、家具删除和家具多选通过。浏览器回归使用模拟 API。

## 2026-12-07 尺寸弹窗内快捷键

家具尺寸弹层（`CanvasFurnitureSizeDialog`）以 `aria-modal="true"` 打开时，原先会连同其他弹层一起屏蔽画布快捷键，导致面板打开后无法 Delete 或撤销/恢复当前对象。现在由弹层自身接管：

- `Delete` / `Backspace` 删除当前对象；单件走 `deleteObject`，批量走 `deleteFurnitureGroup`，成功后关闭弹层并清理选中。
- `Ctrl+Z` / `Ctrl+Y` 直接调用 store 的 `undo` / `redo`，弹层保持打开；单件宽深输入与「当前占地」按实时 `store.objects` 同步，批量保留用户输入的目标值。
- 输入框、旋转角度输入、原位换图例子表单内不拦截；其他 `aria-modal`、原生 `dialog:modal` 或 3D 白模在上层时不操作。
- 历史导致当前对象消失时关闭弹层并静默清理选中，不显示「已删除」提示。

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| `pnpm build` | 通过 | Nuxt 生产构建 |
| `pnpm e2e:delete-modules` | 通过 | 模拟 API；尺寸弹层内 Ctrl+Z / Ctrl+Y 同步宽深、Backspace 删除当前模块，既有删除、共享行与历史用例通过 |
| `pnpm e2e:multi-furniture` | 通过 | 模拟 API；多选、整组操作与尺寸弹层回归，普通模式操作列保持绝对定位 |
| `pnpm e2e:single-space` | 通过 | 模拟 API；尺寸弹层的宽度校验与空间回归，并新增组合模式操作列文档流与全部控件弹窗边界断言 |
| `pnpm e2e:workflows` | 通过 | 本机 3001 预览服务，拦截 API；完整工作流回归 |
| `MOCK_API=1 pnpm e2e:smoke` | 通过 | 本机 3001 预览服务，模拟接口；上传、总览、设计、排版与方案流程 |
| `git diff --check` | 通过 | 本次改动空白检查 |

补充执行（2026-12-07 本轮）：`pnpm e2e:module-recommendations`、`pnpm e2e:product-scheme`、`pnpm e2e:space-obstacles`、`pnpm e2e:layout-regions` 通过；`pnpm e2e:preview-drag` 停在既有 `tab-style-recommendation` 超时，`pnpm e2e:layout-planning` 停在既有购物车撤销断言，均与本轮尺寸弹层改动无关。`pnpm e2e:channel-copy` 在 Ctrl+左键条带步骤失败，已用还原工具栏改动后的基线复现。`pnpm test:furniture-snap`、`pnpm test:mixed-layout`、`pnpm test:layout-reference-task`、`pnpm test:layout-channels`、`pnpm test:auto-layout-primary` 通过。

未执行：真实 Office 后端/数据库联调、真实浏览器人工验收、独立 lint/typecheck 与统一 CI（项目当前未配置后两者）。浏览器用例均拦截 API，不能替代真实业务验收。

## 2026-12-14 PR #83 合并复核

- [PR #83](https://github.com/Chen-Minghuan/rsdp-office/pull/83) 保留点外关闭和组合尺寸弹窗防溢出。按家具目标 ID 或参考标记初始化表单，撤销重做后仅单件宽深跟随实际尺寸，批量未提交值保持原样。
- 只读、方案忙碌和对象拖动期间停用尺寸弹窗窗口快捷键。切换楼层、空间或方案时关闭原尺寸弹窗。参考草稿继续绑定打开时的标记，主线白模巡查只读条件继续生效。
- `pnpm build` 与 `e2e:multi-furniture`、`e2e:delete-modules`、`e2e:single-space`、`e2e:layout-regions`、`e2e:preview-drag`、`e2e:workflows`、`MOCK_API=1 e2e:smoke` 通过。家具多选新增批量宽深撤销、重做与巡查只读快捷键回归。浏览器使用本机 Chrome 和模拟 API，未执行真实联调或业务验收。PR 无 Java/CAD 改动。

## 后续

- 两处快捷键守卫目前分别实现；若后续新增快捷键，可抽出共享的键盘事件守卫，避免输入框、弹层和 `inert` 判断分叉。
- 产品选型只读角色的撤销入口是否继续沿用按钮现状，属于既有权限交互，未在本轮改变。
