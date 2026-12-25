# SE-020 从空间编辑进入产品画布

状态：部分实现（产品画布已接入 3D 白模工作台；四态入口区分与后端正式推荐前置核验未完成）
更新日期：2026-12-25
负责人：姚荣涛
基线/交付版本：`origin/main`（`abe138f9`）切出的 `yrt/product-canvas-entry` 工作区
关联：需求「03-空间编辑 > 画板」；产品画布后续功能任务

## 目标与验收

触发：用户在整层画布右下角或进入房间后的选品步骤点击「进入产品画布」。
结果：进入产品画布页面，直接呈现与产品选型工作区「3D 白模」一致的三维场景及交互。
范围：本轮接通入口、顶部导航与 3D 白模工作台；四态门禁细化、后端正式推荐前置核验不在本轮。

- [ ] 整层和单房间右下角「进入产品画布」按未保存、待复核、待确认排版和可选品状态区分；阻断时说明原因
- [ ] 刷新直达、只读账号验收（本轮刷新直达已由模拟 UI 回归覆盖，只读权限分支未单独回归）
- [ ] 后端独立核验正式推荐的前置状态
- [x] 三处入口（整层画布右下角、选品步骤右下角、顶部导航）均进入产品画布页面
- [x] 产品画布直接渲染 3D 白模，并复用点选、旋转、替换模块、商品绑定、装修预览、AI 概念效果图、定位到 2D 与关闭返回
- [x] 产品画布右侧边栏支持按空间保存、恢复与重置 3D 视角（仅产品画布启用，刷新或离开返回后恢复）
- [x] 无空间、空间未通过进入校验时给出提示与返回空间编辑入口

## 现状与依赖

- `frontend/app/pages/product-canvas.vue` 复用 `OfficeCanvasWhiteModelPreview`（`inline` 模式）：按 `route.query.zoneId` → `store.designZoneId` → `store.activeZoneId` → 首个空间解析当前空间，经 `store.enterDesign` 校验后同步回地址栏；只读规则与产品选型页一致（审计只读或无项目 `EDIT` 权限）。
- `WhiteModelPreview` 新增可选 `showAiRender`，内联产品画布保留「AI 概念效果图」按钮，方案页只读内联行为不变。
- `WhiteModelPreview` 新增可选 `rememberView`（仅产品画布传入）：右侧边栏底部固定「确认视角」与「重置」操作区，通过 `frontend/app/utils/whiteModelViewStorage.ts` 按 `storageScope + 楼层 + 空间` 保存相机位置/观察目标到 localStorage；打开或切换空间时只恢复一次，其他重绘不回拉镜头；存在当前空间记录时在确认按钮右侧显示「重置」，清除记录并立即恢复默认取景（装饰预览同步前景墙显隐）。只读账号与装修预览只读态同样可操作，属于本地浏览偏好，不写回设计数据。
- 白模关闭或「定位到 2D」跳回 `/canvas?mode=design&view=products&floorId=…&zoneId=…`（定位附带 `select=<家具ID>`）；`canvas.vue` 读取 `select` 并在空间就绪后选中对应家具。
- `useWorkspaceNavigation` 将 `product-canvas` 纳入项目设计工作流，侧栏空间树与 `ProjectFloorTree` 在 `/product-canvas` 切换空间时留在当前页面并更新 `{ floorId, zoneId }`；侧栏入口携带当前空间上下文。
- 四态门禁目前仅复用 `zoneEntryBlocker`（几何/复核确认）；未保存、待确认排版和可选品状态区分仍待后续实现，正式推荐的后端核验也未接入。

## 实施步骤

- [x] 新增产品画布占位页
- [x] 顶部导航「产品画布」指向占位页
- [x] 整层画布与选品步骤按钮跳转占位页
- [x] 统一按钮样式并同步顶部导航 e2e 断言
- [x] 产品画布接入 3D 白模与相同交互
- [x] 侧栏空间切换、关闭/定位返回路径
- [x] 新增 `e2e:product-canvas` 模拟 UI 回归
- [x] 产品画布右侧边栏 3D 视角保存、恢复与重置（按空间隔离）
- [ ] 产品画布四态门禁与后端正式推荐核验（后续任务）

## 验证记录

| 日期 | 版本/环境 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | 工作区，模拟 API | `corepack pnpm build` | 通过 | — |
| 2026-12-18 | 工作区，模拟 API | `corepack pnpm e2e:topbar-nav` | 通过；覆盖 6 项导航顺序、产品画布/提案册占位页与高亮、数据录入员单入口 | `e2e:workflows` 未运行 |
| 2026-12-18 | — | `git diff --check` | 通过 | 真实后端与人工业务验收未执行 |
| 2026-12-21 | PR #124 合并版本，模拟 API | `pnpm build`、`pnpm e2e:topbar-nav`、`pnpm e2e:workflows` | 通过，覆盖三个入口和跳转保留楼层 ID | 真实后端与人工业务验收未执行 |
| 2026-12-25 | 工作区，模拟 API | `pnpm build` | 通过 | 真实后端与人工业务验收未执行 |
| 2026-12-25 | 工作区，模拟 API | `pnpm e2e:product-canvas` | 通过；覆盖 `/product-canvas?floorId=…&zoneId=…` 刷新直开白模、家具/墙体统计与空间标题、点选、拖动与旋转写回（排版确认失效）、AI 概念效果图弹窗、侧栏切换空间留在页面并更新 URL、定位到 2D 携带 `select`、未复核空间阻断、无空间空状态、关闭返回产品选型地址 | 替换模块/商品绑定/装修预览复用白模组件，未在本脚本重复覆盖；只读账号未单独验证 |
| 2026-12-25 | 工作区，模拟 API | `pnpm e2e:proposal-3d` | 通过；方案页只读内联白模行为未受 `showAiRender` 影响 | — |
| 2026-12-25 | 工作区，模拟 API | `pnpm e2e:topbar-nav` | 失败：本分支新增的产品画布白模直达断言通过，随后停在既有 `scheme-step-select` 可见性等待（产品选型侧栏默认停在自动布局页）；用 `git stash -u` 在干净 HEAD 复跑同一失败 | 未修改该既有断言，真实后端未验证 |
| 2026-12-25 | 工作区，模拟 API | `pnpm e2e:white-model` | 失败：停在既有「替换模块」`desk-manager` 选项等待（当前模板下拉仅列无配椅单桌模板，基线同文）；用 `git stash -u` 在干净 HEAD 复跑同一失败 | 未修改该既有脚本，真实后端未验证 |
| 2026-12-25 | 工作区，模拟 API | `pnpm test:white-model-view`、`pnpm build`、`pnpm e2e:product-canvas`、`pnpm e2e:proposal-3d`、`git diff --check` | 全部通过；单测覆盖视角键隔离、非法数据归一化、读写清除与无存储降级；产品画布 e2e 新增覆盖右侧栏按钮位置、确认保存镜头、刷新/离开返回恢复、其他空间不套用、重置清除并立即恢复默认视角且刷新不再恢复；方案页只读白模行为未受影响 | 真实后端、独立 lint/typecheck、只读账号分支与人工验收未执行 |
| 2026-12-25 | — | `git diff --check` | 通过 | 真实后端、Java/CAD 与人工业务验收未执行 |

## 交付与下一步

本轮修改 `frontend/app/pages/product-canvas.vue`、`WhiteModelPreview.vue`（含产品画布右侧「确认视角 / 重置」本地视角持久化）、`useWorkspaceNavigation.ts`、`canvas.vue`、`SpatialStructureSection.vue`、`ProjectFloorTree.vue`、`DesignWorkflowSidebar.vue`、`SpaceReview.vue`、`frontend/package.json`，新增 `frontend/app/utils/whiteModelViewStorage.ts`、`frontend/scripts/test-white-model-view-storage.mjs`、`frontend/scripts/e2e-product-canvas.mjs` 与 `e2e:product-canvas` 脚本，并更新顶部导航 e2e 断言。产品画布四态门禁、只读账号回归、真实后端联调与后端正式推荐前置核验留待后续任务。
