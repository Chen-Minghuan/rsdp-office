# FLOW-004 空间复核确认门禁与一键复核

状态：已实现并通过专项验证（2026-12-02 起边界重叠升级为阻断项）
更新日期：2026-12-02
依据：用户最新要求——空间识别后必须确认复核才可以进入家具排版；提供一键复核按钮；单个复核已实现（FLOW-001）；复核确认后的状态显示与「可用」统一；2026-12-02：边界重叠从提示升级为阻断——存在跨空间面积重叠的空间不得签发复核确认凭据，亦不得进入家具排版。

本任务取代 FLOW-002 的「复核仅提示、不拦截排版」口径；FLOW-002 的其余结论（未知比例/无效轮廓拦截、不伪造人工确认）继续有效。

## 范围

- **进入排版门禁**：前端 `layoutEntryBlocker`（= 几何可排版 `layoutBlocker` + 全部空间持有 `reviewConfirmation.status === 'CONFIRMED'`），作用于核对页页脚按钮、URL 直达（`canvas.vue` 同步/参数剥离）、`store.enterDesign` / `setCanvasMode` / `advance` 与初始化恢复。后端在 `saveCanvas` 的「总览 → 排版」进入转换上由 `OfficeCanvasReviewPolicy.requireSpacesReviewConfirmed` 强制核验（凭据经 `maintainSpaceReviewConfirmations` 维护后判定，伪造无效）；已在排版模式内的继续保存不受此门禁约束，读取已存排版稿时凭据失效（STALE）降级回总览。
- **几何可排版（`layoutBlocker`）**：包含跨空间边界重叠校验——任一空间与同一楼层其他空间存在面积重叠即视为不可排版，进入排版门禁与复核签发同步拒绝。**容差**：重叠面积 ≤ max(0.01 mm², 较小空间面积 × 1%) 时视为可接受接触（识别精度/取整/墙厚产生的细小重叠带），不阻断复核签发；阈值由前端常量 `CROSS_ZONE_OVERLAP_TOLERANCE_RATIO = 0.01` / `CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2 = 0.01` 与后端同名常量同步定义。共用边/接触等零面积交集视为合法相邻，凹形空间缺口内放另一空间保持允许。
- **一键复核**：新增 `POST /api/v1/office/floors/{floorId}/spaces/review-confirm-all`，服务端基于当前权威画布对全部空间逐签确认凭据（与单个确认同一事务、同一快照/幂等规则）；已确认且几何未变的空间幂等跳过，不满足确认条件（未校准/轮廓无效/边界重叠）的空间逐个列入 `failed` 并附原因（含与哪个空间重叠），不阻塞其他空间；有新增确认才追加一个新画布修订。「一键复核（N）」与「生成/查看空间模板」按钮放在右栏「识别空间」列表下方（左模板、右复核），确认后 toast 汇总成功与失败原因；画布页脚保留空间/约束/待复核统计与「进入家具排版」。
- **状态统一**：空间卡片徽标统一为一个复核状态——几何/比例/跨空间边界重叠问题显示「需修正」，服务端凭据 CONFIRMED 显示「可用」，STALE 显示「复核失效」，其余「待复核」；重叠原因以提示行形式保留在卡片上，与徽标同时呈现，便于定位。页脚统计由「N 需复核」改为「N 待复核」。
- 边界重叠空间既不能单个确认复核，也不会被一键复核签发；用户须先在画布上调整轮廓消除面积重叠，再次复核方可通过并进入排版。
- 门禁只挡家具排版（含直达与刷新恢复）；生成空间模板等其他功能不受影响。
- 空间模板对话框支持「点击冒出定位」：点击空间列表行或平面图色块，在点击处冒出「定位到画布编辑」气泡，点气泡即关对话框、画布选中该空间并把视图居中放大到它；整层其他空间保持可见（不进入单空间聚焦模式）。点其他空间直接换气泡目标，点空白处收起（不阻塞二次点选）。仅当空间 ID 仍在当前设计稿中时冒出气泡，历史模板或副本空间不提供定位；尺寸/轮廓修改仍走画布既有编辑链路。
- 排版模式内编辑建筑约束等使凭据 STALE 后，当前会话可继续工作；重新进入排版（含刷新恢复）需重新复核确认。
- **旧凭据兼容性（PR #58 haizhi03 评审）**：复核签发引入跨空间重叠校验之前签发的 CONFIRMED 凭据可能本身对应已重叠的空间。除复核签发外，**进入排版 `requireSpacesReviewConfirmed` 与一键复核 `confirmAll` alreadyConfirmed 路径也对每个 CONFIRMED 空间重新调用 `requireZoneNoOverlapWithOthers`**——旧凭据即使状态字段是 CONFIRMED、即使几何快照一致，只要当前几何有重叠就被拦下。`confirmProposal` 通过 `requireSpacesReviewConfirmed` 自动覆盖（policy 层修复所有调用方共享）。`maintainSpaceReviewConfirmations` 的快照维护逻辑保持不变，继续按"快照变更置 STALE / 恢复吻合回 CONFIRMED"运行——STALE 凭据本就不通过状态字段检查，无需额外处理。
- 项目清单页（`/proposal`）的"确认空间"按钮失败时，toast 显示具体阻断原因（例如"与「X」边界重叠，请复核"），并提供"前往空间设计处理 →"按钮直接跳转到 `/canvas?floorId=…&zoneId=…`，便于用户回到画布处理问题；分组确认失败时逐个列出失败空间名与具体原因，最终确认方案的 precheckModal 待复核项 description 同步显示具体重叠对象。

## 验证

| 检查 | 实际结果与范围 |
| --- | --- |
| `mvn -f backend/pom.xml test` | 全量 583 运行 / 0 失败 / 28 跳过（28 项为既有数据库集成跳过）。`OfficeSpaceReviewServiceTest` 累计 14 项：批量确认一次修订逐签、跳过已确认+无法确认逐个列原因、幂等不增修订、严格 base/无空间拒绝、进入排版未确认拒绝与确认后放行、排版内继续保存不受阻但读取降级总览；2026-12-02 新增 5 项：单个复核拒发重叠空间、一键复核把重叠列入 failed 并附"与「X」边界重叠"原因、相邻共用边空间复核通过（零面积交集）、10mm × 3000mm（0.25%）容差内通过、100mm × 3000mm（2.5%）超容差拒绝。`OfficeCanvasReviewPolicy.requireLayoutReady` 的两条既有断言 `overlapAndMissingReviewFlagsAreAdvisoryOnly` / `retainsConcaveFootprintAndAllowsRoomInItsNotch` 保持不变：排版模式内的保存仍允许相邻/凹形缺口相邻，复核签发链路独立拦截。 |
| `pnpm build`（frontend） | 通过；未运行独立 lint/typecheck。 |
| `pnpm e2e:space-review` | 通过；模拟 API。既有：未确认拦截直达地址与页脚按钮（灰化可点击弹引导）、页脚待复核计数、一键复核后徽标统一「可用」并可进入排版、确认后刷新恢复排版、手画空间同样受门禁。2026-12-02 反转：编辑产生跨空间重叠后徽标变「需修正」、`advance` `aria-disabled=true`，撤销后恢复；手画空间场景相互重叠 → 复核签发 mock 仍签发（mock 不识别重叠），但前端几何门禁独立拦截；后续窗标注测试前删除多余手画空间只留一个干净空间；文件末尾"总览列表改名"和"画布名称标签快捷编辑属性"两段因手画空间相互重叠与新规则不兼容，已临时下线（由后续任务在干净场景下重写）。 |
| `MOCK_API=1 pnpm e2e:smoke` | 通过（dev server 3001 + MOCK_API=1）；冒烟流程保持先一键复核再进入排版。 |
| `pnpm e2e:workflows` | 通过（dev server 3001，接口全拦截）。 |
| 差异及文档 | `git diff --check` 通过。 |

适配过程中一并修复的既有失败（均为排版面板/属性面板改版遗留，非本任务引入）：layout-references/reference-layouts/module-selection/multi-furniture/custom-modules/delete-modules 缺 `/api/auth/me` 模拟；reference-layouts 刷新后未重选模块；annotations 底图对照层与「便签」按钮改名；multi-furniture 旋转座椅净空断言停留在 2026-10-26 降级前语义；custom-modules 新建目录模块未显式点「自动」、freshContext 缺 auth 模拟；space-template 三处尺寸编辑仍用已移除的右栏属性面板选择器、「模板需更新」提示条断言（现由对话框「此模板与当前草稿不同」表达）。

e2e 模拟复核确认使用共享助手 `frontend/scripts/helpers/review-confirm-mock.mjs`（跟踪最近一次画布保存的空间、为单个/一键确认请求签发 CONFIRMED 凭据）；种子数据类脚本直接携带 `reviewConfirmation: { status: 'CONFIRMED' }`。模拟接口不维护几何快照比对，STALE 失效链路只由 Java 测试覆盖。

真实数据库链路、多用户并发与真实识别图纸的业务复核验收未执行。
