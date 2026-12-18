# GEOM-021 空间边框/面积修改的内容拦截弹窗

日期：2026-12-16。状态：已实现（2026-12-18 拆分空间前内容清空确认已编码并通过模拟 UI/纯函数验证）；以下按轮记录实际执行的纯函数、前端构建与模拟 API 专项。`e2e:space-review`、`e2e:geometry-content-guard` 与 `e2e:smoke` 仍停在既有脚本断言，真实后端联调与人工业务验收未执行。

## 目标

空间核对页中，修改数值宽深、拉伸/顶点/重描等边框编辑、旋转、合并/相减/柱形剔除以及尺寸校准会改变空间轮廓或面积。当受影响空间内已有结构类对象时，提交前弹窗拦截，按空间列出内容，由用户逐空间选择「撤销」或「清空」。

已确认口径：

- **撤销**：只撤销该空间本次操作，保持其原边框/面积及对象不变；多空间操作中其余空间继续执行。
- **清空**：接受该空间本次修改，并清空该空间全部结构类对象：家具（含商品引用）、该空间购物车行（含手动加购与共享行扣减/拆分/改挂）、六类建筑障碍（门洞/窗/禁放区/柱/井道/其他）、泡泡布置区、通道（含旧字段 `layoutPreferences.exclusions` 旧禁放区）、设施；保留批注、箭头、参考图、测距连线及其他布局偏好。仅有批注等非结构对象时不触发拦截。
- **纯平移不拦截**：空间整体拖动沿用 GEOM-007 的内容随动逻辑；拉伸、顶点编辑、重描、旋转等非平移变化才拦截。
- **多空间逐行独立**：柱形剔除、尺寸校准等同时影响多个空间的操作，弹窗列出所有受影响且有结构内容的空间，每行各自提供「撤销」「清空」，全部决定后一次性先应用几何，成功后再清空所选空间对象；取消整个弹窗则所有空间保持原状。

### 本轮坐标契约修正

首次从 `SOURCE_PAGE` 校准到 `WORLD_MM` 时，不能让部分空间继续停留源坐标，否则违反整稿单一坐标框架。因此首次校准只要存在「撤销」行，就拒绝整单并提示改选「清空」或取消，不提交几何或清空事务。所有空间已统一为毫米后的再次校准仍支持逐空间撤销；被撤销空间保留自己的旧比例，参与校准的空间分别从自己的旧比例换算到当前全局新比例。

## 实现

- `frontend/app/utils/spatial/zoneContent.ts`：`structuralContentForZones` / `zoneStructuralContent` 统计家具、已选商品、六类障碍、泡泡区、通道、旧禁放区、设施及自有/共享购物车行；`hasStructuralContent` 判定是否触发；`clearZoneStructuralPatch` 只清结构字段与 `channels`/`exclusions`，不改名称、用途、轮廓、测距与其他排版偏好。弹窗与页面共用 `GeometryGuardDecision` / `GeometryGuardRow` 类型。
- `frontend/app/utils/cartLineReduction.ts`：复用共享购物车行拆分/改挂逻辑，`planZoneContentClear(objects, cart, zoneIds, newLineId)` 移除目标空间家具、删除自有/手动行、按保留空间扣减或拆分共享行并重绑家具 `cartLineId`；不就地修改输入。
- `frontend/app/stores/office.ts`：
  - `clearZoneObjects(zoneIds)` 改为异步复用 `commitCanvasCart`，与紧随其前的几何修改共用一次 `canvas/cart-transaction` 和一条撤销历史；购物车变化比较包含行 ID、数量、`zoneId` 与 `zoneName`，仅改共享行归属也会提交；
  - 事务准备阶段重新计算清空计划，成功后才应用画布/购物车并清理 placement/clipboard 临时状态；失败返回 `false`，保留本地几何草稿与明确保存错误，不显示清空成功；
  - 首次校准在 store 层同样拒绝留下源坐标空间；再次校准优先读取当前 `floorPlan` 全局比例，每个空间使用自己的 `mmPerSourceUnit` 计算换算系数，轮廓、障碍、布置区和设施保持一致；
  - `cutColumnsFromZones(columns, excludedZoneIds)` 先按计划过滤撤销空间，再做单位一致性校验与提交。
- `frontend/app/utils/spatial/review.ts`：底图比例始终优先使用当前图纸全局比例，不再因首个空间被撤销而误用旧比例。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：统一拦截助手 `requestGeometryGuard`，路由/楼层切换/卸载时取消等待；接入数值宽深、删除顶点、自由变换（先以 `detectTranslation` 放行纯平移）、旋转、沿墙重描、合并与空间相减、柱形剔除和尺寸校准。所有清空调用均等待保存结果；失败时提示“清空内容未保存”，不继续成功反馈。首次校准的逐空间撤销由坐标保护拒绝。取消弹窗保留未保存的尺寸编辑/轮廓编辑状态；几何操作失败时不清空对象。
- `frontend/app/components/OfficeCanvas/GeometryContentGuardDialog.vue`：`role="dialog" aria-modal="true"` 弹窗，展示标题/说明与逐空间内容明细、每行「撤销」「清空」按钮、已决定状态及旧禁放区数量；多行需全部决定才提交；`Esc`、右上角关闭、遮罩与「取消本次操作」取消整个操作。
- 既有 `frontend/scripts/e2e-space-cutouts-and-doors.mjs` 同步适配拦截弹窗和原子事务模拟：选择清空后断言 A 空间几何已裁剪、家具移除，邻室 B 与家具确认保持不变。

## 验证

以下均为本轮实际执行结果。浏览器脚本使用模拟 API，不包含真实后端、数据库、真实图纸或人工业务验收；未运行独立 lint/typecheck、统一 CI、Java 或 CAD 测试。

- `pnpm test:zone-content-clear`：通过。覆盖结构内容统计、原始旧 `exclusions` 拦截与清空、清空补丁保留字段、单/多空间清空计划、共享行拆分改挂与重绑、共享行仅改归属、手动行删除和输入不变。
- `pnpm test:zone-translation`：通过。新增 `5e-7` 浮点偏差仍识别为纯平移、`2e-6` 顶点差异拒绝为纯平移的边界用例；`EPSILON = 1e-6` 仅吸收浮点加减误差，在毫米场景即 `1e-6 mm`，不是业务几何容差。
- `pnpm test:cart-line-reduction`：10 项通过。
- `pnpm build`：通过；保留既有 `layoutPlanning.ts` / `layoutScoring.ts` 重复自动导入和大 chunk 警告。
- `pnpm e2e:geometry-content-guard`：通过，覆盖：
  1. 数值改宽深弹窗明细、弹窗前不提交、Esc 取消、逐空间撤销/清空、非结构内容保留及共享/手动购物车处理；
  2. 删除顶点实际执行清空、旋转拦截，以及一次撤销通过同一事务恢复几何、家具、障碍和购物车；
  3. 柱形剔除跨共享墙逐空间独立决定；底图重描的撤销与清空；
  4. 已统一毫米空间的再次校准：撤销空间保留原几何与旧比例，清空/无内容空间按各自旧比例换算，底图使用当前全局比例；第二次校准不放大首次浮点误差；
  5. 首次 `px` 校准存在撤销行时整单拒绝，所有对象、购物车和源坐标保持不变，不发送清空事务；
  6. 合法旧 `exclusions` 加载后迁移为建筑禁放区并触发拦截；共享行只改归属时本地和模拟服务端均改挂；事务失败时本地对象不清空、几何保留为草稿、保存错误可见且模拟服务端不变。
- `pnpm e2e:zone-move`：通过（有内容空间纯平移不弹窗、内容随动及一次撤销恢复）。
- `pnpm e2e:space-cutouts-and-doors`：通过（含原子事务模拟、斜墙外开门保存与墙角换向失败反馈）。
- `pnpm e2e:space-obstacles`：通过；已更新到当前「设置」菜单、房间轮廓/原始底图开关及「退出房间」入口。
- `pnpm e2e:workflows`：通过；已更新到当前空间方案 DOM、退出房间控件和顶部“空间编辑”回总览语义。
- `MOCK_API=1 pnpm e2e:smoke`：通过；已更新到当前选择/拖动工具、缩放按钮及高亮样式。
- `pnpm e2e:space-review`：**未通过**。旧入口、复核、重叠提示、批量删除及事务等待等断言已修正并执行到后续步骤；最后一次运行在 `boolean-bar` 中等待旧文案「第 2/2 步：点击与」超时。按用户要求停止继续测试，本项不能记为通过。
- `git diff --check`：本轮代码阶段通过，仅 Windows 换行提示，无空白错误。

本轮未提交、未推送；模拟验证不等于真实集成或业务验收。

## 2026-12-17 两个空间合并强制清空

- 合并前有结构内容时，弹窗按一行汇总两个空间的家具、已选商品、六类障碍、泡泡区、通道、设施和购物车，确认按钮明确显示「合并并清空」；撤销或取消保持两空间不变，无待清结构内容时直接合并。
- 合并成功提示明确：两个空间的家具、商品、购物车、障碍、泡泡区、通道和设施均清空，批注、箭头、参考图保留；被并入空间的三类保留对象改挂保留空间。
- `mergeZones` 不再提前改挂购物车。合并后的清空按保留/被并入两个来源空间 ID 调用，确保 `canvas/cart-transaction` 的 `previousCart` 仍是服务端原始购物车，同时正确删除被并入空间的手动行并处理跨空间共享行。
- `e2e-geometry-content-guard.mjs` 新增两个空间均含完整结构内容的场景，覆盖汇总数量、撤销、强制清空、三类对象保留、未参与空间、共享购物车、单条撤销历史及一次撤销完整恢复。

### 本轮实际验证

- `pnpm test:zone-content-clear`：通过；`pnpm test:cart-line-reduction`：10 项通过。
- `pnpm build`：通过；仍有既有重复自动导入和大 chunk 警告。
- 使用本机 Chrome 执行 `pnpm e2e:geometry-content-guard`：通过（默认 Playwright Chromium 未安装，首次启动失败后显式指定现有浏览器）。
- 使用本机 Chrome 执行 `pnpm e2e:workflows`：通过。
- 使用本机 Chrome 执行 `pnpm e2e:space-review`：**未通过**，仍在 `boolean-bar` 的旧文案「第 2/2 步：点击与」断言处超时；本轮未修改该无关旧断言，不记为通过。
- `git diff --check`：通过。
- 真实 Java 后端/数据库联调、Java/CAD、独立 lint/typecheck、统一 CI 与人工业务验收未执行；本轮未提交、未推送。

## 2026-12-17 合并弹窗分空间展示与前置相连校验

- 合并点选第二个空间后，先校验单位基准并用 `unionRings` 判断两个空间是否相连且可并成单一无孔轮廓；不相连或无法合并时直接提示错误、清空点选并保持在合并第 1 步，不再先弹出内容清空弹窗；通过后再统计两个空间各自的结构内容。
- 合并弹窗按空间分行展示，只列出有家具等内容的空间：只有一个空间有内容时显示一行，两个空间都有内容时显示两行（保留空间在前、被并入空间在后），每行展示对应空间名称与内容明细。
- `GeometryContentGuardDialog` 新增 `variant: 'per-row' | 'merge'`（其余边框修改仍用逐行按钮）；合并模式隐藏逐行按钮，在弹窗右下角统一显示「撤销」「清空」按钮，撤销保持两个空间不变，清空完成合并并清空两个来源空间的结构内容。
- `e2e-geometry-content-guard.mjs` 合并场景改为断言两行空间内容、右下角按钮、撤销与清空；新增不相连合并不弹内容弹窗，以及仅一个空间有内容时只显示该空间一行的场景。

### 本轮实际验证

- `pnpm build`：通过；仍有既有重复自动导入和大 chunk 警告。
- `pnpm test:zone-content-clear`、`pnpm test:space-boolean`：通过。
- 使用本机 Chrome 执行 `pnpm e2e:geometry-content-guard`：通过。
- `git diff --check`：通过。
- 本轮未运行 `e2e:space-review`、`e2e:workflows`、真实 Java 后端/数据库联调、Java/CAD、独立 lint/typecheck 与统一 CI；未提交、未推送。

## 2026-12-17 PR #113 合并修复

- 数值改宽深必须通过空间轮廓校验。宽深与同次提交的名称、用途一起处理。无效尺寸保留原几何和结构内容，未发送清空请求。
- 改宽深、旋转、重描、拖动顶点、删点、合并、相减、柱形剔除及尺寸校准需要清空时，在临时副本上生成新几何、选品与画布对象。服务端一次提交成功后替换画布，并记录一条撤销历史。失败保留原画布、清单和历史，切换楼层时也不会保存失败的修改。
- 合并时保留 PR #116 的只读选择和房间锁定规则。进入「编辑轮廓」后可拖动空间内部来整体平移，边角仍用于轮廓调整。
- 前端构建、五组纯函数与 `git diff --check` 通过。生产构建上的模拟 API 回归通过几何内容拦截、空间移动、柱形门洞、房间右键操作、项目楼层、主工作流与冒烟。几何专项补充 1×1 mm 无效尺寸和事务失败后切层的断言。
- 完整空间核对与建筑标注回归在修复版和 PR 合并预览基线上分别停在「去校准」按钮与 390px 图层位置断言。真实后端、Java/CAD 与人工业务验收未执行。

## 2026-12-18 拆分空间前的内容清空确认

- 拆分点选第二个空间后先做几何校验（锁定、单位基准、重叠、差集结果、完全重合无剩余区域）；不满足时直接提示「无法拆分：…」，不弹内容弹窗。
- 任一待拆空间存在家具、已选商品、购物车行、障碍、泡泡区、通道、旧禁放区或设施时，复用内容拦截弹窗并以只读 `confirm` 模式按有内容的空间列出明细，底部统一提供「取消」「清空」；两个空间均无结构内容时保持直接拆分的原流程与原成功提示。
- `GeometryContentGuardDialog` 新增 `confirm` 变体（隐藏逐行按钮，底部「取消」「清空」），`Esc`、遮罩、关闭、取消均取消本次拆分且不改动几何、家具或内容。
- `store.splitZones(firstId, secondId, clearIds)` 在同一画布/购物车事务内先用 `planZoneContentClear` 清空来源空间结构内容与对应购物车行，再执行 `planSplitReassignment`；单条撤销可一次恢复几何、家具、障碍、泡泡区、设施和购物车。批注、箭头、参考图继续按原拆分规则重分配或跨边界提示。
- `splitReassign.ts` 新增 `planSplitGeometry`，由页面预检与 store 共用。

### 本轮实际验证

- `pnpm test:split-reassign`：通过，新增拆分工况前置校验（正常重叠、无重叠、单位不一致、完全重合）及先清空横跨家具/设施/障碍/购物车后再成功拆分的用例；`pnpm test:zone-content-clear`：通过。
- `pnpm build`：通过，仍有既有重复自动导入与大 chunk 警告。
- `pnpm e2e:space-cutouts-and-doors`：通过（模拟 API），覆盖仅有单侧内容时只列有内容空间、两个空间都有内容时各列一行、弹窗明细、取消不改几何与家具、清空后完成拆分并移除家具、一次撤销恢复，以及无内容空间直接拆分不弹窗。
- `pnpm e2e:geometry-content-guard`：**未通过**，停在既有第二次尺寸校准断言“此前撤销空间按自身旧比例换算到新全局比例”（`e2e-geometry-content-guard.mjs:659`），与本轮拆分/弹窗变体路径无关，未修改该校准断言。
- `git diff --check`：通过，无空白错误。
- 本轮未执行真实 Java 后端、Java/CAD、独立 lint/typecheck 与统一 CI；该改动已提交为 `d4ea3dfb`，下述评审补测改动未提交、未推送。

### 2026-12-18 评审补测与修复

- `store.splitZones` 的预览清空计划捕获 `planZoneContentClear` 抛出的共享行数量不足错误并返回可读提示，避免清空预览产生未处理异常；预览与提交共用同一清空/重分配计划函数，避免两处逻辑漂移。
- `SpaceReview.vue` 拆分分支拆分锁定与几何预检判断，提示文案不变；修正 `planSplitGeometry` 注释，明确页面与 store 各自调用同一校验。
- `test-split-reassign.mjs` 补充：仅清空一侧来源空间时保留另一侧障碍与共享购物车行改挂重绑；清空后批注保留且横跨界线的批注仍阻断拆分；共享行数量不足时抛出明确错误。
- `e2e-space-cutouts-and-doors.mjs` 模拟接口改为回传提交后的购物车、维护服务端购物车并支持注入事务失败；拆分场景补充 Esc、右上角关闭、遮罩、取消按钮四条取消路径，弹窗明细包含家具/购物车/障碍/泡泡区/通道/设施，清空后移除结构内容并移除购物车、保留批注与其他布局偏好，一次撤销恢复几何、家具、障碍、泡泡区、设施、通道与购物车；新增事务保存失败、共享行数量不足、不相连空间不弹窗前置报错，以及两空间均有内容时一次撤销恢复。以上均为模拟 API，不包含真实后端或人工验收。

#### 本轮实际验证

- `pnpm test:split-reassign`、`pnpm test:zone-content-clear`、`pnpm test:cart-line-reduction`、`pnpm test:zone-translation`、`pnpm test:space-boolean`：通过。
- `pnpm build`：通过，仍有既有重复自动导入与大 chunk 警告。
- `pnpm e2e:space-cutouts-and-doors`：通过（模拟 API，含本轮新增取消路径、清空/撤销内容与失败场景）。
- `pnpm e2e:workflows`、`pnpm e2e:zone-move`：通过（模拟 API）。
- `pnpm e2e:geometry-content-guard`：**未通过**，仍停在既有第二次尺寸校准断言（`e2e-geometry-content-guard.mjs:659`），与本轮拆分改动无关，未修改该校准断言。
- `MOCK_API=1 pnpm e2e:smoke`：**未通过**，停在既有工具栏提示文案断言（`e2e-smoke.mjs:99`，当前提示为「拖动房间可移动…」）；更新该断言后又在「绘制新空间期间撤销禁用」（`e2e-smoke.mjs:199`）失败，属主线既有界面变更导致的旧断言，本轮未修改并已还原冒烟脚本。
- `git diff --check`：通过。
- 真实 Java 后端/数据库联调、Java/CAD、独立 lint/typecheck 与统一 CI 未执行；模拟 API 结果不代表真实集成或人工业务验收。
