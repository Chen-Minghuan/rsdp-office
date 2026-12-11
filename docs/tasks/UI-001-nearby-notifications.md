# UI-001 空间设计顶部步骤与结果提示

状态：已编码并完成模拟验证，待用户实测
更新日期：2026-12-11
负责人：hxy（AI 会话）
分支：`hxy/nearby-notify`（从 `dev/hxy` 切出并跟踪 `dev/hxy`）
关联：产品需求「空间核对 / 单空间设计」交互；不改后端接口或数据契约，补齐前端复核竞态与提示生命周期防护

## 最终目标

空间设计页不再使用墨绿色浮动 Toast。工具栏下方分为可同时存在的两层：

1. **持续步骤/操作区**：展示当前工具的使用说明、真实操作按钮和未保存内容的退出入口。
2. **自动消失结果区**：集中展示成功、失败和普通提醒；关闭结果只关闭消息，不退出当前模式，也不撤销操作。按 2026-12-11 用户实测要求，**仅复核失败例外显示在画布中央**，其他结果仍留顶部。

范围包括 `/canvas` 的 SpaceReview、CanvasBoard、DesignLayoutSidebar、MixedAutoLayoutPanel，共 84 个既有业务触发点。调用方现有 anchor 参数暂时保留，顶部宿主不再读取这些参数，避免无意义地逐个重写业务调用。

## 已实现行为

- [x] `NotifyHost` 默认使用正常文档流的页面内顶部结果栏，按 `scopeIds` 与 `placement` 过滤当前页面消息；复核失败使用独立的 `canvas-center` 宿主，以 absolute 在画布容器内居中，不使用 fixed。
- [x] `app.vue` 不再挂全局宿主；SpaceReview 使用 `['space-review']`，设计页使用 `['canvas-board', 'design-layout', 'mixed-layout']`。
- [x] 成功浅绿、信息浅蓝、警告浅黄、错误浅红；错误为 15px / 600 字重，其他消息为 13px；长文案完整换行。
- [x] 默认时长：success 4 秒、info 5 秒、warning 8 秒、error 10 秒；悬停暂停，同 scope 替换旧结果，全局最多两条。
- [x] 单个复核失败、一键复核全部/部分失败和请求异常显式显示 12 秒，并在画布中央展示；成功与普通操作失败仍在顶部。
- [x] 结果关闭按钮仅调用 `dismiss(id)`，aria-label 为「关闭结果提示」，标题明确说明不退出当前操作。
- [x] 去除结果替换时的离场动画，避免新旧消息短暂同时存在、重复匹配和文档流跳动。
- [x] 设计页工具引导保留顶部正常文档流；红色 × 仍表示「以后不再显示这条操作提示」，按文案写入 localStorage。
- [x] 单个/一键复核固定原账号、楼层和画布修订；保存后及响应后均检查。单个复核额外比较空间几何签名，旧响应不得确认已修改或删除的空间。
- [x] store 以 `applied / canvas-changed / context-changed` 区分实际应用、同页修改和上下文变化；组件以操作序号与卸载状态过滤迟到提示，旧 `finally` 不得清掉新操作忙碌状态。
- [x] `NotifyHost` 卸载时按自身 `visibleItems` 的消息 ID 调用 `dismiss`，同时清理暂停状态与计时器；顶部/居中宿主不互相清空另一位置的消息。

## 合并空间 / 剔除区域

### 两步说明

- 合并初始：`第 1/2 步：点击最终要保留的空间。第二个点选的空间将被并入并删除。`
- 合并第二步：`第 2/2 步：点击要并入「A」的空间。该空间将被删除，家具与标注转入「A」。`
- 剔除初始：`第 1/2 步：点击要裁剪的空间；下一步选择与它重叠的空间。`
- 剔除第二步：`第 2/2 步：点击与「A」重叠的空间。只裁掉「A」的重叠部分，后点的空间保持不变。`

重复点选同一空间时，分别说明它已经是保留空间或被裁剪空间，以及下一步应选择什么。

### 结果和退出

- 合并成功明确第二个空间已删除，家具、标注、设施与选品转入第一个空间；剔除成功明确第二个空间保持不变。
- 失败前缀统一为「无法合并：」/「无法剔除：」；数据不变、保留当前工具并回到第 1 步。
- 成功退回选择模式；失败结果与持续步骤同时显示。
- 操作条不再提供「取消」按钮；退出说明明确为「再点『合并空间』或按 Esc 退出合并空间」/「再点『剔除区域』或按 Esc 退出剔除区域」，不再使用笼统的“当前高亮工具”。Esc 不再只清除第一次点选。
- `mergeZones(keepId, dropId)` 和 `subtractZone(targetId, cutterId)` 未修改。

## 真实操作的退出入口

画新空间、沿墙重描、两点校准、名称编辑的文字取消统一改为 `.review-cancel-x` 红色 ×：

- 28×28，浅红边框与 hover 底色，圆角使用 `!important` 兼容全局重置。
- aria-label/title 分别说明「放弃未保存内容并退出/关闭」，不与结果消息关闭混淆。
- 保存、应用、退回一点等真实操作按钮保持原样。
- 桌面操作条内位于中间偏右（实测中心约 75.9%），内联表单中不挤压主按钮，窄屏取消右侧预留并保持可达。
- 两点校准顶部仅保留描点步骤和退出 ×；选完两点后，实际长度输入、应用和退出显示在两点附近的画布内原表单，顶部不放数字输入。

## 关键决策

| 日期 | 决策 | 原因 |
| --- | --- | --- |
| 2026-12-10 | 初版采用按钮旁/画布点击处的就近浮动 Toast | 当时目标是让提示靠近触发操作 |
| 2026-12-10 | 最终改为顶部持续步骤区 + 自动消失结果区 | 用户实测后认为浮动 Toast 仍分散注意力，且操作步骤不是可随时消失的消息 |
| 2026-12-10 | 用 scope 过滤迁移 84 个触发点，不逐个清理 anchor 参数 | 保持业务改动最小，避免 84 处无意义改写 |
| 2026-12-10 | 模式状态与消息状态分离 | 关闭失败消息不应意外退出模式或撤销操作 |
| 2026-12-10 | 合并/剔除删除取消按钮，真实未保存模式保留红色 × | 两类操作的退出语义不同，不能共用一个笼统的「取消」 |
| 2026-12-11 | 仅复核失败移到画布中央；校准复用顶部操作条；退出提示写具体工具名；红叉移至中间偏右 | 用户根据四张实测截图提出的最新交互要求，其他提示位置保持不变 |
| 2026-12-11 | 校准顶部只留步骤，数字输入恢复画布；复核响应增加账号/楼层/修订/几何防护；通知随宿主卸载 | 保留用户最终校准交互，并修复竞态、迟到提示和暂停消息残留 |

保留原位：整页门禁错误、每行复核状态、实时校验原因、表单内联错误和其他页面自有提示。`ProductLayoutEditor`、`DesignWorkflowSidebar`、proposal/products/users 不在本期迁移范围。

## 验证记录

以下均为当前最终方案的验证，不沿用初版浮动 Toast 的结论。

| 环境 | 命令或操作 | 结果 |
| --- | --- | --- |
| `frontend/`，Node 22.19.0 | `pnpm build` | 最终通过；有 Node 版本、chunk 和 css sourcemap 警告 |
| `frontend/` | `node scripts/test-review-request-context.mjs` | 7 项断言通过：同上下文接受、修订/几何变化拒绝、切楼层/同楼层 ID 切账号拒绝、上下文变化优先 |
| `frontend/` | `pnpm test:space-boolean` | 通过，10 项断言 |
| 本机 Edge，延迟模拟 API | `pnpm e2e:space-review` | 最终通过；新增单个/批量复核在途修改几何、切楼层迟到响应、正常复核恢复、暂停消息退出/重新进入排版等断言，并覆盖原有几何和交互 |
| 独立生产预览 `127.0.0.1:3210`，本机 Edge，模拟 API | `MOCK_API=1 pnpm e2e:smoke` | 通过：上传→总览→复核→设计→排版确认→方案 |
| 同上 | `pnpm e2e:workflows` | 通过 |
| 本机 Edge，模拟 API | `pnpm e2e:project-floors` | 通过 |
| 独立预览，临时 Playwright 专项 | 普通失败、复核失败、校准和布局计时 | 普通失败约 10020ms；复核失败悬停后移开约 12043ms；校准顶部无数字输入、画布表单存在；画新空间提示宽 374px、高 16.5px、overflow 0 |
| 同上 | `06-review-failure-center.png`、`09-calibration-canvas-form.png`、`10-sketch-hint-layout.png` | 已目检：复核消息居中，校准输入在画布内，画新空间提示单行且红叉跟随末尾 |
| 本机 Edge，原始账号脚本 | `pnpm e2e:workspace-isolation` | 未通过：`e2e-workspace-isolation.mjs:68` 期望首页 redirect 为 `/workspace/project-bench?view=drawing`，实际为 `null`，未执行到账号切换；未删除断言或记为通过 |
| 工作区 | `git diff --check` | 通过，无空白错误或冲突标记 |

空间专项同时验证：失败后数据不变且保留模式、步骤与结果同时存在、关闭结果不退出模式、再点工具和 Esc 退出、操作条无 `boolean-cancel`。

新增用例首次因测试缩放后未恢复原几何，停在既有 `43.2 m²` 面积断言；恢复测试夹具后原样复跑通过。通知卸载测试使用真实「删除选中模块」按钮，不依赖生产组件的内部函数。

## 变更文件

本轮最终方案：

- `frontend/app/components/NotifyHost.vue`
- `frontend/app/composables/useNotify.ts`
- `frontend/app/app.vue`
- `frontend/app/pages/canvas.vue`
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`（既有提交中的注释与现行顶部结果栏一致；当前家具任务未提交改动不属于本次修复）
- `frontend/app/stores/office.ts`
- `frontend/app/utils/spatial/review.ts`
- `frontend/app/assets/css/space-review.css`
- `frontend/scripts/e2e-space-review.mjs`
- `frontend/scripts/test-review-request-context.mjs`
- `docs/bug-records/BUG-001-review-response-lifecycle.md`
- `docs/tasks/UI-001-nearby-notifications.md`
- `docs/status.md`

初版提交 `8c748e5a` 已包含统一通知服务、84 个触发点及 SpatialCanvas 指针事件透传；本轮未重写这些业务逻辑。

## 验证边界与交付

- 浏览器验证全部使用模拟 API；未执行真实后端联调、真实图纸业务验收或部署。
- 同楼层 ID 的账号变化已由状态规则与 store 调用路径覆盖，但原始跨账号 E2E 因首页 redirect 基线断言提前失败，不能视为真实多账号验收。
- 未配置独立 lint/typecheck 与统一 CI，本次没有声称执行这些检查。
- 当前代码未提交、未推送，等待用户实测。
- Obsidian MCP 本次连接失败（ECONNREFUSED），知识库同步未完成；项目文档已更新。
