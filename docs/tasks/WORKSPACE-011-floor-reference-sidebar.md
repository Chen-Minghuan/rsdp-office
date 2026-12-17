# WORKSPACE-011 空间设计侧栏楼层参考图

状态：已编码待验证
更新日期：2026-12-15
负责人：杨雄健
基线/交付版本：`yxj/spatial-structure-tree` 工作区（未提交）
关联：WORKSPACE-009 空间结构树；WORKSPACE-010 项目需求录入弹窗

## 目标与验收

触发：进入空间设计页查看左侧「参考图」；或在项目工作台的「楼层参考图」上传/删除参考图。

范围：空间设计左侧栏新增楼层参考图区块，与项目工作台共用当前楼层参考图数据、上传规则与保存接口；移除画布顶部工具栏的参考图入口与弹层。

- [x] 空间设计左侧栏顺序为空间结构树 → 参考图 → 项目需求，三块高度均分，移除拖拽分隔条；其他页面侧栏保持原两块与拖拽逻辑。
- [x] 参考图标题栏显示上传和铅笔两个按钮（无放大镜）；只读成员看不到两个按钮，仍可浏览。
- [x] 大预览区固定不可拖拽，无图时显示「本区域不可动 点击下列小图，展示在此区域」，默认显示第一张；点击缩略图切换大图。
- [x] 缩略图网格 4 列，超出区域在缩略图区内部滚动，鼠标悬停滚轮可上下滚动。
- [x] 上传按钮向当前楼层补传，沿用项目工作台规则：每层最多 10 张、jpeg/png/webp、上传接口与文件名去扩展名规则。
- [x] 铅笔进入删除状态：每张缩略图显示删除按钮，点一下删除并保存；再点铅笔退出删除状态；列表为空自动退出。
- [x] 保存按项目/楼层串行，响应按发起顺序生效并回写工作区缓存；保存/上传期间禁用编辑；失败显示 `role=alert`，成功后清除。
- [x] 项目工作台继续只显示参考图文件名列表并可删除，不显示缩略图；与空间设计侧栏数据同步。
- [x] 删除画布顶部工具栏「参考图」按钮、参考图弹层及相关悬停预览/产品预览逻辑。
- [x] 回归：更新楼层参考图专项回归覆盖侧栏三块均分、大图切换、滚轮滚动、补传、铅笔删除、保存失败与只读权限；项目楼层、空间结构树、需求录入与侧栏收起回归保持通过。

## 现状与依赖

- 复用现有 `PUT /api/v1/office/projects/{projectId}/floors/{floorId}/references` 与 `POST /api/v1/images/upload`，后端与数据库无改动。
- 楼层参考图仍存于 `office_design_floor.reference_images`，空间设计侧栏与项目工作台读写同一份 `workspace.projects[].floors[].referenceImages`。
- 未验证：真实 Java + PostgreSQL 联调、人工浏览器真实图片上传/权限验收；当前无独立 lint/typecheck 与统一 CI。

## 实施步骤

- [x] 抽取共享上传规则与保存 composable（`utils/floorReferences.ts`、`composables/useFloorReferenceSaver.ts`），项目工作台改用同一保存逻辑。
- [x] 新增 `FloorReferencesSection.vue` 并接入空间设计侧栏三块均分布局。
- [x] 清理 `CanvasToolbar.vue` 参考图入口与弹层。
- [x] 更新 `e2e-floor-references.mjs` 并执行前端构建与相关模拟回归。
- [x] 更新任务与进度文档。

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-15 | 工作区，前端 | `pnpm build` | 生产构建通过 | 无独立 lint/typecheck |
| 2026-12-15 | 生产构建 + 模拟 API | `pnpm e2e:floor-references` | 通过：项目工作台上传/删除/刷新恢复/失败重试/只读；空间设计三块均分、默认大图与缩略图切换、缩略图滚轮滚动、侧栏补传、铅笔删除状态与退出、保存失败提示与恢复、只读权限；工具栏参考图入口与弹层已移除 | 真实后端与人工验收 |
| 2026-12-15 | 生产构建 + 模拟 API | `pnpm e2e:project-floors`、`pnpm e2e:space-structure` | 通过：项目工作台侧栏两块与拖拽、空间结构树功能保持 | — |
| 2026-12-15 | 生产构建 + 模拟 API | `pnpm e2e:requirements-entry`、`pnpm e2e:sidebar-collapse` | 通过：需求录入弹窗/行内编辑与侧栏收起保持 | — |
| 2026-12-15 | 工作区 | `git diff --check` | 无空白错误 | — |

## 交付与下一步

- 前端：`FloorReferencesSection.vue`、`AppSidebar.vue`、`CanvasToolbar.vue`、`ProjectBenchOverview.vue`、`ProjectReferenceImagesEditor.vue`、`useFloorReferenceSaver.ts`、`utils/floorReferences.ts`、`scripts/e2e-floor-references.mjs`。
- 下一步：真实后端环境上传多张参考图并验证项目工作台与空间设计侧栏同步、只读/编辑权限与失败重试；人工核对三块高度与缩略图滚轮观感。
