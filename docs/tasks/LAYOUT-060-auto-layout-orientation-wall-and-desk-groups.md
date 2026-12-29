# LAYOUT-060 自动布局方向/靠墙二级联动与对坐主续桌分组

状态：实现与本地验证完成（前端生产构建、`test-rule-layouts.mjs` 1932 + 754 项纯函数单测及 `e2e-auto-layout-rules.mjs` 模拟浏览器回归全部通过），待提交 PR 与人工业务验收
更新日期：2026-12-23
负责人：Yao Rongtao / Orca 并行任务组（W1–W5）
基线/交付版本：分支 `yrt/auto-layout-wall-and-quad-desks`（基于最新 `origin/main`）
关联：[任务记录模板](README.md)、[产品需求](../product-requirements.md)、[LAYOUT-059 自动排版规则面板与优化](LAYOUT-059-auto-layout-rule-panel.md)、[进度表](../status.md)

## 目标与验收

触发：用户进入房间设计，在右侧栏「自动布局」中点击「打开规则排版」。
结果：可按方向（自动/横排/纵排）与靠墙位置（左/右或上/下或都靠墙）预览排布；职员对坐预览自动合并为职员直线对桌并标出主/续桌，应用落库后保留主续关系、支持设为主桌；全部基于已有家具 ID/引用契约，不产生 `plan-rule-*` 残留引用。

- [x] 方向下拉 `rule-orientation-select` 默认 `auto`（选项 `自动 / 横排 / 纵排`），切 `horizontal` / `vertical` 后预览立即更新且家具朝向与所选方向一致。
- [x] 布局为 `桌岛` 时不渲染 `rule-wall-mode-select`；切到 `靠墙` 后显示靠墙位置下拉：职员空间在 `auto`/`vertical` 下为 `都靠墙 / 上靠墙 / 下靠墙`，`horizontal` 下为 `都靠墙 / 左靠墙 / 右靠墙`（其他空间保持原有左右/上下映射）；职员靠墙按双轴通道切分独立区块、无通道连续贴墙（方式 B）、通道侧预留椅子净空并给出贴通道提示。
- [x] 职员空间 `单排` / `对坐` / `靠墙` 预览无需点击应用即直接渲染 `preview-desk-role-badge-*`（`主桌` / `续桌`），同排最左（横排）或最上（纵排）为 `主桌`；规则排版预览态支持鼠标框选多件预览家具（Shift/Ctrl/Meta 加选）并整体拖动。
- [x] 职员 `一字桌` + `对坐` 连排贴合时优先两两合并为 `desk-four-hidden-desk-only`（职员四人桌，4 座、配 4 把椅），落单或受阻再回退 `desk-pair-desk-only`（职员直线对桌）；`CUSTOM`（6 人）应用后写入 1 张 `desk-four-hidden-desk-only` + 1 张 `desk-pair-desk-only` + 6 把 `chair-office`（相对朝向 `0°/180°`）；2 张桌共享 `manualGroupId`，最左 `main`、右侧 `continuation`，`manualParentId` 指向重映射后的有效家具 ID；画布显示正式 `furniture-group-badge-*`；选中右侧续桌点击「设为主桌」（`set-manual-main`）后该桌变为 `main`、原主桌变为 `continuation`。
- [x] 经理办公室、会议室、培训室、接待空间、洽谈空间均展示方向下拉且 `horizontal` / `vertical` 可产出有效预览；含 `靠墙` 选项的空间（经理办公室/接待空间/洽谈空间）选中 `靠墙` 后显示并可切换靠墙二级下拉出图。
- [x] 选中 `靠墙` 同时显示方向与靠墙位置两下拉时，`360px` 侧栏滚动容器无横向溢出（`scrollWidth <= clientWidth + 1`）。

范围边界：本轮聚焦前端规则引擎、画布预览角标、落库 ID 重映射、规则面板交互、纯函数规则矩阵单测与模拟 E2E 回归；不改动后端接口与数据库表结构。

## 现状与依赖

- 依赖 [LAYOUT-059](LAYOUT-059-auto-layout-rule-panel.md) 已落地的右侧栏规则排版子视图、`desk-only` 无示意椅模板与 `chair-office` 独立办公转椅。
- 手动布局已有主续桌分组规则（`manualFurnitureGroup.ts` 的 `normalizeManualFurnitureGroups`、`withManualFurnitureMain` 与 `canSetManualFurnitureMain`），自动布局落库需复用同一主续关系契约，避免自动方案落库后退化为无分组散桌。

## 核心改动

### 1. 方向与靠墙二级子下拉（引擎与面板）

- `frontend/app/utils/autoLayoutRuleEngine.ts`：
  - 新增 `ruleLayoutControl`（支持区分 `spaceKey = 'staff'`）统一产出 `allowedAngles`（`[0]`/`[90]`）、`wallSides` 与 `strictOrientation`，透传至职员、经理、会议、培训、洽谈的空间/网格/单组放置函数。
  - 重构职员「靠墙」为 `planStaffWallAligned`：按纵排往上下墙靠、横排往左右墙靠；双轴通道切分（V 轴按排间通道分独立区块、U 轴按阻挡通道分段），无中间通道时连续贴墙（方式 B），墙面存在通道时贴通道内侧边缘并输出提示；区块两端按坐人侧提前预留椅子净空（对坐/背靠背双侧预留，单排桌背可贴墙/通道、坐人侧预留），区块内优先居中偏移避免微调通道时整块乱跳。
  - `planAdaptiveArrangement` 在非自动方向传入 `strictOrientation`，不再回退另一朝向。
- `frontend/app/utils/autoLayoutRules.ts`：`ruleWallOptionsForOrientation` 与 `ruleWallSidesForOrientation` 增加可选 `spaceKey` 参数，职员空间按 `vertical/auto` → 上/下、`horizontal` → 左/右，其他空间保持原映射。
- `frontend/app/utils/officeAdaptiveLayout.ts`：`edgeFillSlots` 支持 `walls` 过滤，`planAdaptiveArrangement` 支持 `strictOrientation` 严格限定横/纵朝向。
- `frontend/app/utils/autoLayoutRulePieces.ts`：`placeGroupGrid`、`placeSingleGroup` 支持 `allowedAngles` 优先/限定旋转角集合。
- `frontend/app/utils/autoLayoutRulePlan.ts`：`RulePlanInput` 增加可选 `orientation` / `wallMode`；仅在 `orientation === 'auto'` 时锁定三档主朝向，用户指定方向时按所选方向求解。

### 2. 对坐合并为对桌模块与主续桌分组

- `frontend/app/utils/autoLayoutRuleEngine.ts`：
  - 职员一字桌 `对坐`（覆盖 `桌岛` / `靠墙` / `混合`）连排贴合时优先两两合并为 `desk-four-hidden-desk-only`（职员四人桌，4 座），落单、需求不足 4 位或局部受阻时回退 `desk-pair-desk-only`（2 座）；L 型桌 `对坐` 经 `lPairMergeFromDesks` 合并为 `desk-l-pair-desk-only`（2 座）；剩余单槽位保持单桌。
  - 为 `desk-four-hidden`/`desk-four-open`（两侧各 2 把共 4 把）、`desk-pair` 与 `desk-l-pair` 实现双侧相对朝向落椅探测与房间净空校验（`seatSideFits` 扩展支持 `four-desk`）。
  - `planRuleLayoutProposal` 在职员空间末尾统一调用 `assignAutoLayoutDeskGroups` 生成主续桌分组。
- `frontend/app/utils/autoLayoutDeskGroups.ts`（新增）：
  - `assignAutoLayoutDeskGroups` 识别紧贴侧边相连的职员桌连通分量（支持 `desk-pair` 家族），单件不成组，2 件及以上分配共享 `manualGroupId`，按横排 X / 纵排 Y 排序，最左/最上为 `main`（父指针为空），其余为 `continuation` 并以 BFS 建立无环相邻 `manualParentId` + `row-left`/`row-right` 锚点。
  - `rekeyAppliedProposalFurniture` 在落库时为全部提案家具、`manualGroupId`、`manualUnitId` 生成新 ID，并同步重映射 `manualParentId`，避免引用到 `plan-rule-*` 旧预览 ID。
- `frontend/app/stores/office.ts`：`applyLayoutProposal` 使用 `rekeyAppliedProposalFurniture` 批量重映射后写入 `objects`，保留同组父子引用一致性。

### 3. 预览态与正式态主续角标

- `frontend/app/components/OfficeCanvas/AutoLayoutRulePanel.vue`：在「排版/布局」参数网格新增「方向」下拉与 `v-if="selectedLayout === '靠墙'"` 的「靠墙位置」下拉（传入 `activeRule.value?.key`）；将 `orientation`/`wallMode` 纳入 `planInput` 与 `selectionKey` 实时触发预览重算。
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`：新增 `previewDeskRoleBadges` 渲染预览态主/续桌角标；新增 `selectedPreviewIds` 支持规则排版预览态下鼠标框选多件预览家具（Shift/Ctrl/Meta 加选，实线高亮）并整体拖动，松手一次性写回 `layoutPreview` 并标记 `manuallyAdjusted: true`。

### 4. 纯函数单测与 E2E 模拟浏览器回归扩充

- `frontend/scripts/test-rule-layouts.mjs`：保留原 1932 组规则矩阵及桌岛单调性校验，新增 4 段共 754 项纯函数断言，覆盖全 6 类空间方向（523 项）、靠墙位置映射及职员双轴通道切分/通道侧椅子净空/方式 B 连续贴墙（123 项）、职员一字桌优先合并四人桌及 L 型对桌双侧二部图配椅（63 项）、主续桌分组及 ID 重映射（45 项）。
- `frontend/scripts/e2e-auto-layout-rules.mjs`：扩充覆盖上述全部验收项，包含职员靠墙端头贴合、预览态框选与整组拖动、6 人对坐合并为 1 张 `desk-four-hidden-desk-only` + 1 张 `desk-pair-desk-only` + 6 把椅并共享主续组与「设为主桌」交互断言。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-23 | E2E 中房间多边形 Y 坐标为负值区间（`y ∈ [-10000, 0]`），不能写死 `0..10000` 作为墙面基准 | 识别导入的开放办公区多边形为 `[[0,0],[16000,0],[16000,-10000],[0,-10000]]`，初版写死 `maxY=10000` 导致「上靠墙」断言超时 | 墙面贴合断言改为从 `localStorage` 实时读取目标空间多边形计算 `minX/minY/maxX/maxY` 包围盒，配合 `worldAabb`（旋转 90°/270° 交换宽高）校验 |
| 2026-12-23 | 生产构建下 DOM 元素不挂载 `__vueParentComponent`，预览几何改由预览 DOM 内联样式与 `data-furniture-template` 读取 | Vue 生产运行时不暴露 `__vueParentComponent`；`CanvasBoard` 预览节点内联 `left/top/width/height/transform` 与 `FurniturePreview` 的 `data-furniture-template` 均为生产可见属性 | 预览读取完全基于真实渲染 DOM，同时直接验证画布确实渲染了对应预览件与角标 |
| 2026-12-23 | 已分组家具在画布需连点两次才切为单件选中，随后顶栏才出现 `set-manual-main` | `CanvasBoard.vue` 逻辑：首次点击选中整组（`groupIds`），已选整组上的第二次未拖动点击通过 `singleEditId` 切为单件编辑，并触发 `openFurniture` 将右侧栏切到商品页 | 测试按真实用户手势双击同一续桌选中单件，验证完设主桌后点击 `tab-auto-layout` 切回规则面板继续后续回归 |

## 验证记录

均基于拦截 API 的 Chromium headless 模拟与本地生产构建，未连接真实后端/数据库，不代表业务验收：

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | Windows 11，Node `v24.14.1`，生产构建 `.output/server/index.mjs`（`16000 × 10000 mm` 开放办公区模拟识别样本 `RULE-TEST`） | 在 `frontend/` 执行 `npm run build` | 通过（18.8s，退出码 0，`Build complete`） | 真实部署环境未执行 |
| 2026-12-23 | 同上构建产物；Playwright Chromium headless，`1700 × 1100` 视口 | 在 `frontend/` 执行 `node scripts/e2e-auto-layout-rules.mjs` | 通过（24s，退出码 0，含预览态框选与整组拖动、6 人对坐合并 1 张四人桌 + 1 张直线对桌落库与设为主桌；`pageerror` 为空） | 仅模拟 API，未做真实后端联调 |
| 2026-12-23 | 同上产品代码，Node `v24.14.1` 纯函数直接加载 TS | 在根目录执行 `node frontend/scripts/test-rule-layouts.mjs` | 通过：原矩阵 1932/1932（`failures=0`）+ 扩展 754/754（方向 523 / 靠墙 123 / 对桌与四人桌 63 / 主续与重映射 45） | 仅纯函数层，未替代 UI 与真实集成 |
| 2026-12-23 | 文档相对链接与空白字符检查 | 检查本文件、`docs/status.md`、`docs/README.md` 相对链接与 `git diff --check` | 通过（无断链，`git diff --check` 无输出） | — |

- 未执行：真实后端/PostgreSQL 联调、Java 测试（`mvn -f backend/pom.xml test`）、CAD 测试（`dotnet test`）、`pnpm e2e:workflows` / `MOCK_API=1 pnpm e2e:smoke` 全量主流程、独立 lint/typecheck（项目未配置）与统一 CI、人工业务验收。

## 交付与下一步

完整变更文件清单：

- 引擎与规则：`frontend/app/utils/autoLayoutRules.ts`、`frontend/app/utils/officeAdaptiveLayout.ts`、`frontend/app/utils/autoLayoutRulePieces.ts`、`frontend/app/utils/autoLayoutRuleEngine.ts`、`frontend/app/utils/autoLayoutRulePlan.ts`
- 主续桌分组、落库与预览角标：`frontend/app/utils/autoLayoutDeskGroups.ts`（新建）、`frontend/app/stores/office.ts`、`frontend/app/components/OfficeCanvas/CanvasBoard.vue`
- 面板 UI：`frontend/app/components/OfficeCanvas/AutoLayoutRulePanel.vue`
- 测试与文档：`frontend/scripts/test-rule-layouts.mjs`、`frontend/scripts/e2e-auto-layout-rules.mjs`、`docs/tasks/LAYOUT-060-auto-layout-orientation-wall-and-desk-groups.md`、`docs/status.md`、`docs/README.md`

后续建议：

1. 在真实前后端联调环境中做一次人工业务验收（核验六类空间横纵排、靠墙左/右与上/下、一字/L 型对坐对桌与预览/落库主续桌交互）。
2. 如后续业务需要「主桌」与「续桌」分别选品计价，可单独在 `catalogSelection.ts` 拆分选品分组键。
