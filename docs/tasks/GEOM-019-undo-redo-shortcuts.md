# GEOM-019 撤销 / 恢复键盘快捷键

日期：2026-12-04。
状态：已实现；模拟 API 的 UI 回归通过，真实后端联调与独立 lint/typecheck 未执行。

## 背景

空间核对和产品选型画布已有「撤销」「恢复」按钮，但只能点击。本轮为两处画布补充 Ctrl+Z / Ctrl+Y 快捷键，并让按钮提示直接显示快捷键，减少鼠标往返。

## 行为

- `Ctrl+Z` 撤销，`Ctrl+Y` 恢复；带 Meta、Alt 或 Shift 的组合键不拦截（Ctrl+Shift+Z 仍交给浏览器/其他处理）。
- 与按钮同条件：对应历史栈为空时不响应，也不调用 `preventDefault`；历史由 `office` store 的 `undoStack` / `redoStack` 提供。
- 输入态不拦截：`input`、`textarea`、`select`、`contenteditable`、`textbox`、`combobox`、`spinbutton` 内保留原生文本撤销。
- 已处理的事件（`defaultPrevented`）不重复撤销。
- 设计画布：弹层（`aria-modal`）、3D 白模预览打开时，以及工具栏位于 `inert` 忙碌容器内（方案保存等）时不响应。
- 空间核对：弹层打开时不响应；描点、画区期间沿用 `undoDisabled` / `redoDisabled`，快捷键与按钮一起停用。

## 代码

- `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`：窗口级 `keydown` 监听，触发既有 `undo` / `redo` emit；按钮 `title` 改为「Ctrl+Z 撤销」「Ctrl+Y 恢复」；`inert` 守卫使用工具栏根元素。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：在既有 `traceKey` 中处理 Ctrl+Z / Ctrl+Y，复用 `undoDisabled` / `redoDisabled`；新增 `aria-modal` 守卫，避免模板等弹层打开时操作底层空间；按钮 `title` 同步快捷键。
- `frontend/scripts/e2e-delete-modules.mjs`：设计画布快捷键触发、禁用态、Ctrl+Shift+Z 屏蔽、弹层打开时不撤销。
- `frontend/scripts/e2e-space-review.mjs`：空间核对按钮提示、禁用态、Ctrl+Z / Ctrl+Y、组合键与输入框焦点保留文本撤销。

## 验证（2026-12-04 本机）

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| `pnpm build` | 通过 | Nuxt 生产构建；仍有既有的重复自动导入与大 chunk 警告 |
| `pnpm e2e:space-review` | 通过 | 隔离预览服务 + 模拟 API；快捷键、按钮提示、历史为空、描点/画区禁用及既有空间编辑回归；模板弹层守卫未单独覆盖 |
| `pnpm e2e:delete-modules` | 通过 | 模拟 API；Ctrl+Z 撤销删除并恢复服务端购物车、Ctrl+Y 恢复、Ctrl+Shift+Z 不触发、尺寸弹层打开时不消费历史 |
| `pnpm e2e:workflows` | 通过 | 本机 3001 前端服务，拦截 API；完整工作流模拟回归 |
| `MOCK_API=1 pnpm e2e:smoke` | 通过 | 本机 3001 前端服务，隔离接口；上传、总览、进入设计、排版、方案与改数量流程 |
| `git diff --check` | 通过 | 本次改动空白检查 |

未执行：真实 Office 后端/数据库联调、真实浏览器人工验收、独立 lint/typecheck 与统一 CI（项目当前未配置后两者）。浏览器用例均拦截 API，不能替代真实业务验收。

## 后续

- 两处快捷键守卫目前分别实现；若后续新增快捷键，可抽出共享的键盘事件守卫，避免输入框、弹层和 `inert` 判断分叉。
- 产品选型只读角色的撤销入口是否继续沿用按钮现状，属于既有权限交互，未在本轮改变。
