# LAYOUT-059 自动排版规则面板与优化

状态：实现与本地验证完成（前端构建、1932 组规则矩阵单测与模拟 E2E 回归通过），待提交 PR 与人工业务验收
更新日期：2026-12-21
基线：分支 `yrt/auto-layout-rules`（基于 `d0464ad1`）

## 目标

将房间设计右侧栏的「自动布局 → 方案一」从旧版 9 宫格切换为规则排版子视图，并修复桌类重复图例、三档容量倒挂与进入房间默认页签/测距工具缺失等问题：

1. 规则排版整合进右侧栏：点击「打开规则排版」切换为仅展示规则排版的子视图（带 `← 返回` 回到方案一 / 方案二），默认 `360px` 宽适配笔记本与大屏且无滚动条。
2. 职员空间移除重复的「弧形 L 桌」（`arc-l`），移除 4 个休闲模块组合，保留 4 项并默认 **`工位+椅`**（独立 `chair-office` 办公转椅）。
3. 手动布局、自动布局及各类家具下拉/弹窗统一去重为无示意椅的单桌模板（`*-desk-only`），规则面板内联 SVG 图标去掉桌类小椅子图形；会议室 / 培训室 / 洽谈空间的独立椅子家具对象保留。
4. 进入房间默认展开「自动布局」页签；房间内导航栏接入已有「测距」工具（`tool-measure`）。
5. 修复规则排版三档容量倒挂并锁定三档主朝向。

## 核心改动

### 1. 规则排版引擎与职员空间带椅组合

- `frontend/app/utils/autoLayoutRules.ts`：
  - 移除 `RuleIconKey` 与 `staff.units` 中的 `arc-l`（保留 `manualFurniture.ts` 中 `desk-screen-l` 兼容手动目录和历史实例）。
  - 职员空间与经理办公室桌类规格统一切换为 `*-desk-only` 单桌模板（不画 2D 示意椅、不派生 3D 示意椅）。
  - 职员空间组合收口为 4 项：`不配置（仅主体家具）`、`工位+椅`（默认）、`工位+柜体`、`工位+椅+柜体`。
- `frontend/app/utils/autoLayoutRuleEngine.ts`：
  - 新增 `chair-office` 办公转椅独立生成逻辑（`layoutRole: 'seat'`，不重复计入工位数）：支持一字桌、L 型桌（含 `1200×1200` / `1400×1400` / `1600×1400`）与 Y 型桌三凹口无碰撞探测落椅。
  - 修复 `背靠背` 排布两排桌子旋转角写反（面对面贴死）导致无法落椅的问题；对坐与背靠背带椅时保证双侧椅位净距，单排保留正常紧凑排距。
- `frontend/app/utils/manualFurniture.ts`：
  - 新增 `desk-manager-side`、`table-meeting-training-single`、`table-meeting-training-trapezoid`、`podium-teacher`、`cabinet-side` 模板，并导出 `furnitureCatalogSeatlessTemplates`。
- `frontend/app/types/layoutPlanning.ts`：`LayoutProposal` 增加可选 `officeSeats` / `guestSeats`。

### 2. 算法修复：消除桌岛容量倒挂并锁定三档朝向

实测 `16000 × 10000 mm` 开放办公区 266 组规则组合中，修复前存在 **10 组**容量倒挂（且切档位可能整屋突然旋转 90°）：

- `frontend/app/utils/officeAdaptiveLayout.ts`：
  - `planAdaptiveArrangement` 新增可选 `options?: { allowEdgeFill?: boolean; preferTurned?: boolean }`（默认 `allowEdgeFill: true`，不影响既有调用）。
  - 「桌岛」传 `allowEdgeFill: false`，使候选评分口径与纯主网格输出一致。
  - 同时评估预留双侧靠墙座席净空后的排数（`fit(height - 2 * seatWall)`），避免按无净空多挤 1 排后外排因贴墙被整排裁掉。
- `frontend/app/utils/autoLayoutRulePieces.ts`：`placeGroupGrid` 在外排因座席净空被剔除时额外尝试 `nx - 1 / ny - 1` 重新居中，并支持可选 `preferAngle`。
- `frontend/app/utils/autoLayoutRuleEngine.ts`：透传 `allowEdgeFill: layout !== '桌岛'` 与 `preferTurned`。
- `frontend/app/utils/autoLayoutRulePlan.ts`：先求解「标准」档，对职员空间（非 Y 型桌、非靠墙）锁定其横/竖朝向并透传给紧凑/舒适档（仅在优先朝向完全放不下时回退）。

修复前后对比（`16000 × 10000 mm`，紧凑 / 标准 / 舒适）：

| 组合 | 修复前 | 修复后 |
| --- | :---: | :---: |
| 一字桌 · 单排 · 桌岛 | `70 (90°) / 55 (0°) / 56 (90°)` | `70 (90°) / 63 (90°) / 56 (90°)` |
| 一字桌 · 单排 · 桌岛 · 工位+柜体 | `68 / 52 / 52` | `68 / 61 / 52` |
| 一字桌 · 对坐 · 桌岛 | `56 / 70 / 56` | `70 / 70 / 56` |
| L型桌 · 对坐 · 桌岛 | `36 / 48 / 36` | `48 / 48 / 36` |
| L型桌 · 背靠背 · 桌岛 | `18 / 36 / 32` | `36 / 36 / 32` |
| 全量倒挂数（266 组） | `10` | `0` |

### 3. 家具目录去重（无示意椅单桌版）

- 统一使用 `furnitureCatalogSeatlessTemplates`：`DesignLayoutSidebar.vue`、`CustomModuleDialog.vue`、`SelectedFurniturePanel.vue`、`ProductLayoutEditor.vue`；`CanvasFurnitureSizeDialog.vue` 在非参考草稿模式下过滤为单桌，参考草稿模式保留 `REFERENCE_TEMPLATES` 兼容。

### 4. 右侧栏整合、默认自动布局与房间内测距工具

- `frontend/app/components/OfficeCanvas/DesignWorkflowSidebar.vue`：移除旧版「方案一：根据固定模板布局」9 宫格，替换为「方案一：根据规则排版」按钮；点击后切换到仅展示规则排版的子视图（隐藏方案二与底部操作条，保持 `360px` 宽度不自动拉宽）；进入房间默认展开「自动布局」页签。
- `frontend/app/components/OfficeCanvas/AutoLayoutRulePanel.vue`：精简为适配 `360px` 右栏的布局（顶部 `← 返回` + 空间类型下拉、无示意椅单元体卡片、紧凑参数下拉、三档纵向可点击卡片、按需展开提示/间距对比、底部固定「应用当前方案」）。
- `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`：在 `designPointerTools` 中接入已有「测距」工具（`tool-measure`），复用画布既有 `measureLinkActive` / `toggleMeasureLink` 测距能力。
- `frontend/app/pages/canvas.vue`：`NotifyHost` 增加 `'rule-layout'` 作用域。

## 验证记录

均基于模拟 API 与纯函数，未连接真实后端/数据库，不代表业务验收：

- `corepack pnpm build`：通过（Nuxt 客户端/服务端生产构建完成）。
- `node scripts/test-rule-layouts.mjs`：通过（`rule layout cases: 1932, available: 1932, failures: 0`；覆盖无 `arc-l`、桌类无示意椅图例、职员空间带椅/无椅校验、无越界/无重叠、`confirmedLayoutProblem` 硬校验，以及职员空间「桌岛」`MAX` 模式 `紧凑 ≥ 标准 ≥ 舒适` 单调性断言）。
- `node scripts/e2e-auto-layout-rules.mjs`：通过（覆盖默认展开自动布局、房间内测距按钮开关、无底部抽屉、右栏仅显示规则排版与 `← 返回`、无 `arc-l`、4 项职员空间组合、默认 `工位+椅` 应用写入 `*-desk-only` + `chair-office`、六类空间全部选项可点选与会议室带椅应用）。
- `node scripts/test-white-model.mjs`、`node scripts/test-manual-furniture-growth.mjs`、`node scripts/test-furniture-footprint.mjs`：通过。
- 只读诊断脚本 `diagnose-tiers.mjs`（`16000 × 10000 mm`）：`total: 266, inversions: 0`。
- 截图核对（模拟 API）：笔记本 `1366×768` 与大屏 `1700×1000` 右侧栏均 `359px` 宽、无横向与纵向溢出。
- `git diff --check`：通过。
- 未执行：真实后端/PostgreSQL 联调、Java/CAD 测试、完整 `e2e:workflows`、依赖旧 `functional-category-*` 选择器的既有历史 UI 脚本、独立 lint/typecheck（未配置）及人工业务验收。

## 已知边界

1. 既有规则引擎在「混合」布局下主网格后再执行贪心沿墙补位（`edgeFillSlots`），极端大房间（如 `24000 × 18000`）可能出现个别 `±3` 件补位波动，因此单调性硬断言约束在纯主网格「桌岛」。
2. `compact` / `standard` 预设间距的 `wallMm` 均为 `0`，排距仅差 `100mm`，在部分房间尺寸下会出现三档容量同值（本次未改动全局间距预设）。
3. 规则排版容量与位置为启发式结果，不等于施工或法规核准容量。
4. 本地未跟踪目录 `frontend/prototype/` 不纳入本次 PR。
