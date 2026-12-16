# GEOM-016 家具布置区（多布置区）

状态：已编码待验证（真实业务验收未执行）
更新日期：2026-12-16
基线/交付版本：审查基线 `main@5bb6bdf5`；功能提交至 `8464eef6`；2026-12-12 审查测试补充为未提交工作区
关联：[产品需求](../product-requirements.md)、[架构契约](../architecture.md)、[WORKSPACE-005](WORKSPACE-005-project-overview-navigation.md)

日期：2026-10-27 起草，2026-10-30 定稿并实现。历史实现与验证记录保留如下；2026-12-11 起泡泡图仅用于可视化，不再限制家具可排范围，见下方最新章节。

## 2026-12-16 四种形状、独立边框与键盘退出

### 行为与实现

- 创建入口提供矩形、圆角矩形、正圆和多边形逐点绘制。标准形状同时保存实际 `polygonMm` 与四点 `boundsMm`：圆角半径固定为短边 12%（每弧 8 段），正圆使用 64 点采样且控制框两局部轴始终等长；拖角从控制框重建实际轮廓。多边形仍自由编辑真实顶点。
- 标准形状之间通过 `changeLayoutRegionShape` 显式切换。选择多边形只启动新的逐点绘制，不把当前标准形状静默转换为多边形；普通多边形不提供按包围盒切换标准形状的快捷行为。
- `borderColor` 与 `color` 独立，`borderStyle` 支持 `solid/dashed`，缺省虚线且边框色缺省跟随填充色。普通状态按保存线型渲染，选中仅临时实线高亮；填充透明度继续主区 0.16、非主区 0.07，白模继续统一材质。
- 所有可见泡泡图（含多边形和无 `shape` 旧区域）均可使用填充/边框工具；标准形状工具按控制框定位，多边形按实际轮廓定位。三个弹层互斥，Esc 先关闭弹层再退出选中，点击工具栏/弹层内部不清空选中，点击图形外画布空白退出。
- 快捷栏移除 ×。已保存泡泡图在未逐点绘制、未拖拽、非输入控件、非只读且非重复按键时可按 Enter 删除；Delete/Backspace 沿用删除。逐点绘制 Enter 仍只负责完成。画布文字只显示名称，不再输出边长、距墙或状态后缀；内部量测函数及旧 `wallOffsetsMm` 数据未删除。
- 无 `shape` 旧区域不推断几何；旧 `ellipse` 保留实际点集和 `ellipseBoundsMm`，只有用户显式切换时才转换。样式更新走 `updateZoneLayoutRegions`，不改变几何且不失效排版；创建、形状切换和几何缩放仍走完整保存校验与排版失效链路。无 API、数据库、Java 或 CAD 改动。

### 验证记录

- TDD 纯函数 `test:bubble-contour` 共 8 组通过，覆盖圆角、正圆、旋转控制框、共享变换、默认边框、旧椭圆及矩形等比缩放。既有 `test:layout-regions` 24 组、`test:space-boolean` 10 项和 `test:white-model` 通过。
- `pnpm --dir frontend build` 通过；保留项目既有 Node 版本、重复自动导入、大 chunk 与依赖弃用警告，未声称独立 lint/typecheck。
- `pnpm --dir frontend e2e:layout-regions` 通过，浏览器全部拦截 API。覆盖四种创建、标准形状切换、正圆/圆角缩放、独立填充与边框、线型选中恢复、只显示名称、Enter/Delete、输入框冲突、Esc/点空白、多边形工具栏、旧多边形和旧椭圆加载不迁移，以及既有设施、撤销和刷新持久化；形状/填充/边框浮层在 768、1024、1600 px 三档视口均断言完整留在画布内。设施名称回归先等待上一次拖拽自动保存完成，避免旧保存回写清空尚未提交的输入。
- `pnpm --dir frontend e2e:white-model` 完整通过，覆盖点选、商品绑定、旋转、拖动、通道冲突、推荐门禁、AI 入口及双视角；本轮样式不改变白模统一材质。
- 隔离生产预览上的 `e2e:workflows` 完整通过。脚本按现行四项导航及“空间编辑 → 进入房间 → 产品选型”路径更新，未恢复已经合并的旧“空间设计 / 产品选型”双入口。
- 截图：`output/layout-regions/01-layout-regions-facilities.png`。真实后端/PostgreSQL、人工业务验收、Java/CAD、独立 lint/typecheck 与统一 CI 未执行；本轮未提交、推送或部署。

## 2026-12-12 审查复验与数值容差补充

- 矩形/椭圆控制框识别使用两类**计算容差**：相邻边点积除以两边长度乘积后的无量纲正交误差上限为 `1e-6`；第四角闭合误差上限为 `max(0.01 mm, 两邻边长度之和 × 1e-6)`。前者避免不同边长下的绝对点积尺度漂移，后者以毫米下限吸收旋转、校准和浮点变换尾差；均不是现场测量、施工或行业验收容差。
- `test:layout-regions` 新增正交误差和闭合误差的阈值内接受、阈值外拒绝用例，并将历史遗漏的完成计数从 16 修正为实际的 24 组；最终 24 组全部通过。新增用例首次因误改固定角导致测试夹具不成立，修正为第四角偏移后通过，未修改生产几何规则。
- 白模派生场景现在与二维一致，过滤 `visible=false` 的泡泡图；`test:white-model` 新增启用但隐藏区域用例并通过。`e2e:white-model` 补齐画布 PUT 保存回执，将装修样例移到不重叠位置以遵守现行排版门禁，并移除不再由 store 单独负责的 URL 跳转等待，最终完整通过；浏览器仍全部拦截 API。
- 最终复验：`pnpm --dir frontend build`、`test:layout-regions` 24 组、`test:white-model`、`e2e:layout-regions`、`e2e:project-floors`、`e2e:workflows` 和 `e2e:white-model` 通过。构建保留既有重复自动导入、大 chunk 与依赖弃用警告；真实后端/PostgreSQL、人工业务验收、独立 lint/typecheck、CAD 与统一 CI 未执行。

## 2026-12-11 泡泡图新增家具与取消家具边界拦截

- 矩形/椭圆泡泡图快捷工具栏增加「添加家具」，打开现有家具模块目录；点击泡泡图内部进入既有家具放置链路，家具继续通过 `zoneId` 归属真实房间，不新增 `regionId` 或独立家具体系。修复泡泡图 `pointerdown.stop` 吞掉家具放置点击的问题。
- 手动新增、移动、旋转、尺寸编辑、复制、确认、自动排版、组合排版及 Java 保存/确认核验不再使用泡泡图边界；家具可以完全或部分位于泡泡图外。`enabled`、`visible`、`isPrimary` 仅保留展示/编辑语义，泡泡图修改导致排版确认失效的既有版本规则不变。
- 真实房间完整轮廓仍是硬边界，家具不得部分越出真实房间；碰撞、柱、门洞/禁放区、通道、组合离墙及净距规则保持。泡泡图自身仍校验自交、退化和越出真实房间，不静默裁切。
- 前端纯函数：`pnpm --dir frontend test:layout-regions`（16 组）、`test:layout-planning`、`test:mixed-layout`、`test:auto-layout`、`test:layout-channels` 均通过。自动排版新增用例最初因 `deskRequest` 声明顺序报 TDZ，调整夹具顺序后通过。
- Java：`mvn -f backend/pom.xml -Dtest=OfficeLayoutValidationPolicyTest test` 通过；`mvn -f backend/pom.xml test` 全量通过（退出码 0）。
- 前端构建：`pnpm --dir frontend build` 通过，保留项目既有警告；未配置独立 lint/typecheck 或统一 CI。
- UI（模拟 API，隔离生产构建 `http://localhost:3004`）：`e2e:layout-regions`、`e2e:multi-furniture`、`e2e:workflows` 通过。专项覆盖泡泡图快捷栏打开目录、点击区内新增真实家具、归属与撤销，以及既有区域编辑/刷新回归。初审时 `e2e:layout-planning` 失败于既有撤销恢复 `CART-OLD` 选品断言，`e2e:preview-drag` 未找到既有「家具吸附」按钮；两项续修结果见下节。
- 初审未执行：真实后端/数据库保存回读、真实浏览器登录后的画布业务验收、CAD 与统一 CI；未提交、推送或部署。

## 2026-12-11 分支审查修复与复验

- 规范与需求双轴审查发现：快捷栏缺少规格要求的「添加家具」且旧测试反向断言入口不存在；全部泡泡图隐藏并关闭面板后无法恢复；项目总览额外隐藏了当时 WORKSPACE-005 要求保留的「导入记录」。已分别补齐快捷栏到现有家具目录的事件链、隐藏区域恢复入口和导入记录链接；同时清理椭圆仍参与布局校验的过期注释与文档。**同日后续 WORKSPACE-005 已改为项目总览统一隐藏导入记录，本条“常驻链接”结论不再适用，现行行为以 WORKSPACE-005 为准。**
- 新回归先验证缺陷：旧构建等待 `region-add-furniture` 超时；项目总览导入记录断言以 `0 !== 1` 失败。修复后 `e2e:layout-regions` 与 `e2e:project-floors` 完整通过。隐藏恢复用例覆盖隐藏→关闭面板→恢复入口→重新显示；首次实现被画布指针捕获拦截，增加 `pointerdown.stop` 后通过。
- 最终前端构建通过，保留既有重复自动导入、大 chunk 和依赖弃用警告。`test:layout-regions` 16 组及 `test:layout-planning`、`test:mixed-layout`、`test:auto-layout`、`test:layout-channels` 全部通过。
- 最终相关模拟 UI 均通过：`e2e:layout-regions`、`e2e:multi-furniture`、`e2e:project-floors`、`e2e:floor-references`、`e2e:project-permissions`、`e2e:module-recommendations`、`e2e:workspace-isolation`、`e2e:project-refresh`、`e2e:project-status`、`e2e:workflows` 和 `MOCK_API=1 e2e:smoke`。以上均拦截 API，不属于真实服务或业务验收。
- Java 全量复跑 728 项，0 失败、0 错误、77 项 PostgreSQL 环境门控跳过，`BUILD SUCCESS`。本次修复没有 Java/CAD 改动。
- 初审遗留的 `e2e:layout-planning` 与 `e2e:preview-drag` 失败当时未记为通过，现已由下方续修章节闭环。

## 2026-12-11 撤销购物车与预览吸附回归续修

- 撤销失败根因是排版脚本的通用购物车 POST mock 返回 `data: []`，而不是历史快照漏存：服务端恢复同步将缺失的 `saved.id` 写入别名，导致 `CART-OLD` 变为 `undefined`。测试夹具现按 `CartItemDto` 返回 `lineId`；生产同步增加非空行 ID 守卫，异常响应保留本地购物车行和家具关联。`e2e:delete-modules` 新增畸形响应回归，撤销专项与完整排版规划均通过。
- 排版脚本适配现行空间切换契约：点击空间后进入 `view=products`，后续自动排版操作显式切回「自动布局」；1440×900 仍断言主操作直接可见，1100px 及以下按现有纵向布局验证滚动后可达。未为通过测试撤销现有路由或响应式设计。
- 预览脚本按 LAYOUT-052 保留产品选型页「家具吸附」按钮隐藏断言，通过画布现有 `snapEnabled` v-model 关闭/开启吸附；完整 `e2e:preview-drag` 通过，普通空间设计页开关由 `e2e:multi-furniture` 回归覆盖。
- 最新 `pnpm --dir frontend build` 通过，保留既有重复自动导入、大 chunk 和依赖弃用警告。续修通过的模拟 UI：`e2e:layout-planning`、`e2e:delete-modules`、`e2e:preview-drag`、`e2e:layout-regions`、`e2e:multi-furniture`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`。
- 续修仅修改前端 store 与测试/文档，未重跑 Java/CAD；真实后端/PostgreSQL、人工业务验收、独立 lint/typecheck 与统一 CI 未执行，未提交、推送或部署。

## 历史目标与实现（2026-10-30，已被上述新规则替代）

> 定稿说明：旧草案（2026-10-27）设想「一个可选布局边界」。按 2026-10-30 执行要求改为**多布置区**：每个空间可有零/一/多个正向布置区，最多一个主布置区；不是单一边界对象。

## 目标（定稿）

- 每个空间可挂零/一/多个 `LayoutRegion` 正向布置区；没有启用区时维持旧的全房间可排布行为。
- 绘制：矩形拖绘与逐点多边形（Enter/双击结束，Esc 取消）；提交时完整校验，自交/退化/越界拒绝落库。
- 管理：改名、设主（同空间最多一个）、启用/停用、显示/隐藏（显隐绝不参与几何计算）、整体移动、顶点编辑、删除（删除主区时首个剩余区自动升主）。
- 量测：每条边长度与距墙读数（只读展示，外法线射线量测，不用于几何内缩）。
- 有效可排区 = 启用区并集 ∩ 空间净轮廓（多边形，可为多块/带孔，绝不退化为矩形包围盒）；硬禁放区/门洞净空/通道仍由既有机制另行扣除。
- 凹形、负坐标、相互重叠的区域必须正常工作；旧画布没有该字段一律按空数组，严禁自动创建矩形。
- 空间几何变化后越界/畸形区域保留并由 UI 标记「需人工修复」，不静默裁切或删除。
- 前后端校验等价：前端 `allowedPlacementAreas` 与服务端 `OfficeLayoutValidationPolicy.allowedPlacementArea` 同语义。

## 实现（2026-10-30）

- 契约：`frontend/app/types/spatial.ts` `LayoutRegion`（regionId/spaceId/name/polygonMm/shape?/ellipseBoundsMm?/color?/isPrimary/visible/enabled/wallOffsetsMm）；`ZoneObject.layoutRegions` 可选数组。polygonMm 为世界毫米 Y 向上（与障碍同一约定），画布换算用 `layoutRegionRing`/`layoutRegionWorldRing`。
- 纯函数：`frontend/app/utils/spatial/layoutRegions.ts`（有效可排区、校验、量测、设主/删除/移动/顶点、旧数据 sanitize）。
- 排布接入：`officeManualPlacement.officePlacementHardProblem`（手动放置/确认）、`layoutPlanning.planLayoutProposal`、`mixedLayout.planMixedLayout` 均改为按有效可排区判定（null=旧全房间；[]=无可排交集；其他=并集∩空间，逐多边形判定而非包围盒）。
- 画布 UI：工具栏「布置区」（矩形/多边形）、画布左侧面板（列表/改名/设主/启停/显隐/删除/边长与距墙读数/需修复标记）、区域渲染（主区高亮、停用虚线、选中顶点手柄、边量测标注）、移动与顶点拖动提交。
- Store：`saveZoneLayoutRegion`（绘制/移动/顶点提交，完整校验+量测刷新）、`updateZoneLayoutRegions`（列表操作；启用集合或多边形实际变化才使排版确认失效）；几何变化只失效本空间排版确认（家具 layoutConfirmed=false、submitted=null），不触碰开发 A 的空间复核确认（reviewConfirmation 白名单不含 layoutRegions）。旋转/校准/合并空间时同步换算区域几何。
- 服务端：`OfficeLayoutValidationPolicy` 对 layoutConfirmed 家具核验「启用区并集 ∩ 空间」（java.awt.geom.Area，多边形非包围盒）；畸形/越界/归属不符的区域跳过不拒存（标注数据不阻断整稿保存，与前端「需修复」语义一致）。无数据库迁移：`office_canvas.objects_json` jsonb 透传。

## 验证（2026-10-30）

- 纯函数：`pnpm test:layout-regions` 14 组断言（含多区域并集非包围盒、凹形缺口不可排、null/[] 语义、量测、设主/删主升主、sanitize 不自动创建）。
- 服务端：`OfficeLayoutValidationPolicyTest` 新增 6 例（越区拒绝、停用回退全房间、并集非包围盒、凹形缺口、畸形跳过），`mvn -f backend/pom.xml test` 全量 233 项（3 项数据库环境未配置跳过）。
- UI（模拟 API）：`pnpm e2e:layout-regions`（矩形/多边形绘制、设主、改名、启停、显隐不改几何、量测读数、移动、顶点编辑、删主升主、撤销、刷新持久化、空间轮廓不变）。
- 回归：`pnpm build`、`test:space-boolean`、e2e:space-obstacles / e2e:single-space / e2e:layout-planning 通过。
- 未执行：真实数据库保存回读、真实业务排版验收；坐标换算与 C 侧布局引擎集成属后续联调。

## 依赖

GEOM-011 障碍标注交互；LAYOUT-021 通道体系；GEOM-014 布尔运算（polygon-clipping 求并/交/差）。交接 C（布局引擎）：`LayoutRegion` 契约、`allowedPlacementAreas` 语义（null=[]=多块的三分支）、坐标换算约定、失效触发点（saveZoneLayoutRegion / updateZoneLayoutRegions 签名变化）、测试夹具（test-layout-regions.mjs 与服务端 6 例）。

## 2026-12-11 矩形布置区角点缩放

### 行为与实现

- 修复矩形放置后拖角只移动单顶点、变成普通四边形的问题。`LayoutRegion.shape` 记录创建工具：矩形工具写 `rect`，多边形工具写 `polygon`；该字段仅决定前端编辑语义，不参与布局计算。
- `resizeLayoutRegionRect` 固定被拖角的对角，以固定角的两条邻边为局部轴，将指针投影为两个独立缩放系数并联动重建三个相关角。宽深可非等比调整，支持 `rotateZone` 后的旋转矩形，保持顶点顺序和四角直角。
- 非四点、非正交/非闭合矩形、非法坐标或索引、退化、面积无效及零/负缩放返回 `null`；画布保留最后有效预览，不翻转或提交退化几何。越出空间仍由既有保存校验拒绝。
- 按用户选择，仅新绘制矩形获得该行为。无 `shape` 旧区域不推断、不迁移、不增加修订，与 `polygon` 一样继续单顶点编辑；多边形工具创建的四点矩形也保持自由改形。
- 保存、量测刷新、整体移动、撤销、排版失效和布局引擎不变；无 API、数据库、Java 或 CAD 改动。

### 验证记录

- `pnpm --dir frontend test:layout-regions`：18 组断言通过，覆盖四角、非等比缩放、固定对角、旋转矩形、输入不可变、量测清除、退化/翻转、sanitize、多边形及旧数据。
- `pnpm --dir frontend build`：通过；保留项目已有重复自动导入与大包体积警告，未声称独立 lint/typecheck。
- `pnpm --dir frontend e2e:layout-regions`：首次因旧 `button[title="撤销"]` 选择器与当前 `title="Ctrl+Z 撤销"` 不符而超时；改用现有 `aria-label="撤销"` 定位后重跑通过。覆盖新矩形直角/对角/非等比断言、四点普通多边形单顶点编辑、无 `shape` 旧区域不迁移及刷新恢复，浏览器全部拦截 API。截图：`output/layout-regions/01-layout-regions-facilities.png`。
- `BASE_URL=http://localhost:3002 pnpm --dir frontend e2e:workflows`：通过，连接本次生产构建的隔离预览并拦截 API。Browser 预览真实会话仅到登录页，401 不代表画布业务验收。
- 未执行：真实后端/数据库保存回读、人工业务验收、Java/CAD、独立 lint/typecheck 与统一 CI；未提交或部署。

## 2026-12-11 布置区快捷工具栏与椭圆颜色

### 行为与实现

- 选中可见 `rect`/`ellipse` 布置区时，区域下方显示屏幕像素尺寸的矩形工具栏；跟随移动、角点预览、缩放、平移及视图旋转，水平钳制，下方空间不足时翻到上方。普通多边形、无 `shape` 旧区域和隐藏区域不显示。
- 形状按钮在矩形/椭圆间切换；颜色按钮展开左侧大当前色块和两行预设色板；叉号复用既有删除、删主升主和撤销链路。色板支持焦点外关闭，Escape 只关闭色板并恢复焦点，不清空区域选中。
- `shape` 增加 `ellipse`；`color` 仅接受 `#RRGGBB`，运行时非法值回退默认绿。颜色通过 `patchRegion` 持久化，不改 `polygonMm`，不使排版确认失效；形状切换经 `saveZoneLayoutRegion` 完整校验并失效本空间排版。
- 椭圆使用局部 U/V 半轴生成固定 64 点内接多边形并写入 `polygonMm`，新增 `ellipseBoundsMm` 保存四点矩形控制框。二维显示与白模使用同一椭圆采样轮廓；上方 2026-12-11 最新规则已取消泡泡图对家具边界的限制，因此不再用于有效可排区或服务端家具校验。无 Java、API 或数据库改动。
- 椭圆仍显示四个控制角，拖角固定对角、独立缩放局部宽深并重新采样；切回矩形精确恢复当前控制框。移动、空间旋转和单位校准通过共享点变换同步实际环和控制框，避免漂移。
- 椭圆不显示或保存 64 条采样弦的边长/墙距量测。白模直接使用椭圆采样轮廓，但本次颜色只改二维画布，3D 继续既有统一布置区材质。

### 验证记录

- `pnpm --dir frontend test:layout-regions`：23 组断言通过，新增椭圆面积、采样轮廓、精确切回、旋转局部轴、四角缩放、同步变换、颜色清洗与旧数据回归。测试编写中修正 JSON 快照丢弃 `undefined` 和旋转半轴期望值两处断言错误，最终全部通过。
- `pnpm --dir frontend build`：通过；保留项目已有重复自动导入与大包体积警告，未声称独立 lint/typecheck。
- `pnpm --dir frontend e2e:layout-regions`：首次因 `OfficeCanvas` 子目录组件自动导入带前缀、短名工具栏未渲染而超时；改为显式导入并重建后完整通过。覆盖工具栏贴下方、选色不改几何/排版确认、撤销、矩形/椭圆切换、椭圆缩放/移动/切回、叉号删除、普通多边形/隐藏/旧区域不显示及刷新恢复；全部拦截 API。
- `BASE_URL=http://localhost:3002 pnpm --dir frontend e2e:workflows`：通过，使用本次生产构建的隔离预览并拦截 API。Browser 预览真实会话仅到登录页，不作为画布业务验收。
- 截图：`output/layout-regions/01-layout-regions-facilities.png`，可见椭圆下方工具栏、大当前色块和预设色板。
- 未执行：真实后端/数据库保存回读、人工业务验收、Java/CAD、独立 lint/typecheck 与统一 CI；未提交或部署。
