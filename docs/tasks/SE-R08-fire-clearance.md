# SE-R08 消防净空禁放规则与贯通校验

日期：2026-12-21
状态：已合入本地 `main` 并修复三项 P2。验证范围与待验收项见下方记录。

## 目标与规则（定稿）

- **净空尺寸依据**：仅 `FIRE_FACILITY` 人工确认的净空（`clearanceConfirmed: true` 且 `clearanceMm > 0`）构成禁放硬规则；净空环为消防设备占地包围盒外扩 `clearanceMm`（沿用 `facilityClearanceRing` 口径）。不虚构消防规范数值。
- **历史标注兼容**：存量消防设施即使有 `clearanceMm` 但缺 `clearanceConfirmed`，按「历史提示型标注」处理：仅提示、不阻断；可在属性卡点击「确认该净空」或直接填写/拖动净空手柄转为人工确认。
- **无可信尺寸**：缺 `clearanceMm` 或非正数尺寸时明确显示「未设置可信净空尺寸」，保留 300mm 默认参考范围仅作视觉提示，不参与任何硬校验；新建设施不再自动写入 300mm 净空值。
- **受限家具类型**：非座椅类家具（桌、柜、沙发、前台等大型不便移动家具）受限；可移动座椅（`layoutRole=seat`、`chair-*` 模板、`moduleSnapshot.kind=chair/seat` 或 `category=座椅`）允许进入净空范围。
- **三入口同一口径**：手动放置/移动/旋转/确认、自动排版（通用/自适应/规则/组合与混合排版）与后端确认对同一「人工确认净空样本」使用相同状态、家具类型与几何规则。
- **净空调整复核**：确认净空的值/位置或确认状态变化时，通过绑定签名比较使当前空间已确认排版失效（`layoutConfirmed=false`），不退出设计页；仅显隐变化不改变绑定签名，不影响排版确认。

## 实现

- 纯函数规则模块：`frontend/app/utils/spatial/fireClearance.ts`（无运行时依赖）——净空状态、受限家具判定、确认净空区域生成、绑定签名；`facilities.ts` 保留视觉净空环与提示文案并复用同一状态口径。
- 字段：`SpatialFacility.clearanceConfirmed?: boolean`（随画布 `objects_json` jsonb 透传，无数据库迁移）；`sanitizeFacilities` 仅对消防设施且具备正数净空时保留确认标记。
- 手动放置：`officePlacementHardProblem` 接入 `fireClearancePlacementProblem`，约束覆盖拖动、旋转、缩放、粘贴、确认排版等既有入口；座椅放行。
- 自动排版：`officeAutoLayout`、`officeAdaptiveLayout`、`autoLayoutRuleEngine`/`autoLayoutRulePieces`、`layoutPlanning`、`mixedLayout` 将确认净空作为受限家具硬阻挡；座椅不受阻；提示型/无尺寸不进入阻挡。
- 后端确认：`OfficeLayoutValidationPolicy.requireConfirmedValid` 独立解析消防设施 `pointsMm`（WORLD_MM Y 向上转画布坐标）与确认净空，确认家具为受限类型且压占禁放范围时拒绝并返回明确原因；座椅放行；历史/无尺寸净空不阻断。
- Store：`saveZoneFacility`/`removeZoneFacility` 比较 `fireClearanceBindingSignature`，确认净空绑定变化时调用 `_invalidateZoneLayoutConfirmation` 使本空间排版确认失效。
- UI（`CanvasBoard.vue`）：消防设施属性卡显示净空状态文案（已确认 / 历史提示型 / 未设置可信净空尺寸）、填写净空即确认、历史存量 300mm 可点击「确认该净空」；净空环按确认状态区分透明度并带 `data-fire-clearance-state`；调整/移动确认净空后提示受影响排版已标记待复核。`SpaceReview.vue` 新建设施不再默认写入 300mm 净空。

## 验证记录

| 日期 | 版本/环境 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-21 | 分支 `yxj/fire-clearance-validation`，本地 Node | `node scripts/test-fire-clearance.mjs` | 通过；覆盖状态区分、受限/允许家具、手动放置同一净空样本、自动排版避让与提示型不阻挡、绑定签名、sanitize | 真实浏览器未执行 |
| 2026-12-21 | 同上 | `node scripts/test-layout-facilities.mjs`、`test-layout-planning.mjs`、`test-mixed-layout.mjs`、`test-rule-layouts.mjs`、`test-auto-layout.mjs`、`test-reference-layouts.mjs`、`test-layout-regions.mjs` | 全部通过 | — |
| 2026-12-21 | 同上 | `mvn -q -f backend/pom.xml -Dtest=OfficeLayoutValidationPolicyTest test` | 通过；新增确认净空拦截受限家具、座椅放行、历史/无尺寸不阻断用例 | 全量 Java 见下方记录 |
| 2026-12-21 | 同上 | `mvn -f backend/pom.xml test` | 通过：Tests run 1065，Failures 0，Errors 0，Skipped 137 | 真实数据库联调未执行 |
| 2026-12-21 | 同上 | `pnpm build` | 通过 | — |
| 2026-12-21 | 未执行 | 浏览器 UI 回归、真实后端/数据库联调与人工业务验收 | 未执行 | 待补 |

## 依赖与相关

- 前置：[GEOM-018 设施/点位标注](GEOM-018-spatial-facilities.md)、`frontend/app/utils/spatial/obstacles.ts`、`docs/architecture.md` 空间核对与排版校验约定。
- 验收点对应：规则明确（本文件「目标与规则」）；三入口一致（前端纯函数 + Java 专项测试）；历史提示型与无可信尺寸明确表现（状态文案、提示文案与不阻断测试）；调整净空后受影响排版复核失效（绑定签名 + store 失效 + UI 提示）。

## 2026-12-22 PR #132 复审修复

- 房间 Plan 切换使用包含有效消防净空矩形的排版约束快照。旧 Plan 遇到约束变化时仍可切入，家具与选品保留，排版恢复为待复核。旧快照缺少净空字段时按无有效净空比较。名称及显隐变化不影响快照。
- 通用单件居中和网格在候选生成前按所选家具识别消防净空限制。独立办公转椅继续使用净空内可用位置，柜体等受限家具仍须避让。
- 画布与清单事务忙时，确认、编辑或删除设施标注会提示重试。设施更新与排版确认失效共用一次画布修订、一次撤销记录和同一份保存快照。

| 范围 | 本轮验证结果 |
| --- | --- |
| 前端生产构建 | `pnpm build` 通过。 |
| 前端纯函数 | `test:fire-clearance`、`test:auto-layout`、`test:auto-layout-primary`、`test:layout-planning`、`test:layout-facilities`、`test:layout-regions`、`test:mixed-layout`、`test:reference-layouts`、`test:rule-layouts` 通过。消防净空专项覆盖独立转椅居中和网格的唯一可用位置，以及同坐标柜体继续避让。 |
| Java / 隔离 PostgreSQL | `mvn -f backend/pom.xml test` 共 1,100 项，0 失败、0 错误、7 跳过。含 43 项排版校验和 5 组方案切换用例，覆盖启用、调整、移除净空及改名、显隐兼容。 |
| Chromium 模拟 API | `e2e:room-context-actions`、`e2e:auto-layout-rules` 通过。延迟重做房间方案粘贴，期间确认净空提示稍后重试且画布修订、设施和家具保持原状态；保存完成后可重试确认并撤销。 |
| 其他回归 | `test:adaptive-layout` 的 T 型对组数量断言和 `e2e:workflows` 的手动布局页签断言在合入前的 `9573253d` 同样失败。模拟冒烟停在旧空间选择提示文案。`e2e:layout-regions` 的旧版排版入口及后续泡泡图面板断言阻塞，未到达设施用例。 |
| 未覆盖 | 浏览器连接真实后端的完整流程和人工业务验收。 |
