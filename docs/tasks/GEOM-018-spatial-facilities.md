# GEOM-018 设施 / 点位标注

日期：2026-10-30 新增并实现（此前无任务卡）。状态：已实现（单空间画布 UI、纯函数校验、模拟 API 验证通过）；真实业务验收未执行。

## 背景

在既有障碍体系（GEOM-011 柱/门洞/窗/禁放区）之上补充设施标注：消防设施、电箱、踢脚线、电源点位、弱电点位。这些对象语义各异，不能全部塞进矩形障碍模型。

## 目标（定稿）

- 三类形态分开建模：点位型（电源/弱电，shape=point）、线型（踢脚线，shape=polyline）、占用型（消防/电箱，shape=polygon）。
- 默认语义全部为标注与提示：点位只提示位置；踢脚线是靠墙安装提醒；占用型可人工标注操作净空（clearanceMm），缺省只提示不阻断。
- 净空数值必须来自人工标注，不得虚构消防规范数值；需要实际禁放时另行创建 NO_PLACEMENT 障碍。
- 全部设施不扣净面积、不进入 zoneLayoutExclusions、不参与排版硬阻断；窗的标注型行为不得回归。
- 显隐只影响渲染；标注随空间旋转/校准/合并同步换算。

## 实现（2026-10-30）

- 契约：`frontend/app/types/spatial.ts` `SpatialFacility` + `SpatialFacilityKind`（FIRE_FACILITY/ELECTRICAL_BOX/SKIRTING/POWER_OUTLET/DATA_OUTLET）；`ZoneObject.facilities` 可选数组。pointsMm 为世界毫米 Y 向上（同障碍约定）。选择独立的 facilities 数组而非新障碍 kind：障碍模型仅 POLYGON + excludesFloorArea 语义，且服务端把所有非 WINDOW 障碍当排除区，混入会破坏「不扣面积、不阻断」语义。
- 纯函数：`frontend/app/utils/spatial/facilities.ts`（标签/形态推导、占地环、净空环=包围盒外扩（诚实标注）、校验、排版提示 facilityLayoutHints 供 C 侧使用、旧数据 sanitize）。
- 画布 UI：工具栏「设施标注」五类入口（点位单击、踢脚线逐点 Enter/双击、消防/电箱拖绘矩形）、设施图层（点型标记/线型粗线/占用型虚线占地+净空点线）、编辑卡（名称/操作净空/显隐/备注/删除）、移动与顶点/端点拖动。
- Store：`saveZoneFacility`（校验通过才落库）、`removeZoneFacility`；提示型对象，不使排版确认失效。
- 服务端无改动：facilities 在 `office_canvas.objects_json` jsonb 透传，不参与确认核验；无数据库迁移。

## 验证（2026-10-30）

- 纯函数：`pnpm test:layout-facilities` 7 组断言（形态推导、点位/线型/占用校验、净空环外扩、提示不阻断、sanitize）。
- UI（模拟 API）：`pnpm e2e:layout-regions` 同脚本覆盖（点位放置、踢脚线逐点、消防拖绘+人工净空/名称/备注、显隐、移动、删除、不进入 obstacles 不扣面积、刷新持久化）。
- 回归：`pnpm build`、e2e:space-obstacles（窗标注行为未回归）等通过；Java 全量 233 项（3 跳过）无改动相关失败。
- 未执行：真实数据库保存回读、真实业务验收；设施提示与排版面板的集成展示属 C 侧联调。

## 依赖

GEOM-011 障碍标注（窗的标注型语义为其先例）；GEOM-016 共用逐点绘制与坐标换算约定。

## 2026-11-30 踢脚线沿墙拖绘 + 点位标注与尺寸

用户反馈踢脚线逐点绘制「Enter/双击结束」交互不稳定，且点位缺少明显标注。本轮修订：

- 踢脚线新建改为复用画窗的沿墙拖绘：按下起点选最近墙边，拖动终点投影到同一有限墙段，松开即保存（过短拖动不保存并提示）。几何上从窗逻辑抽出共享 `lineOnZoneWall`（obstacles.ts），窗继续包装为 1mm 标注带，踢脚线直接存两个端点；仍存 `facilities` 的 `SKIRTING`，颜色 `#8b5a2b`、普通线宽 5、选中线宽 8 不变。已有多段历史踢脚线继续显示和端点编辑，逐点取点仅保留给多边形布置区。
- 窗与设施标注可见化：窗在线段中点显示「窗」（GEOM-015 同步记录）；设施图层文字标注补 `facility-label-<id>` 可定位标记，内容与默认名称不变。
- 点位标记尺寸可编辑（同日已被下方「电源/弱电改为占地矩形」取代）：电源/弱电编辑卡曾新增标记宽度/深度输入，默认 150×150mm，每轴限 50–600mm。

验证见本节下方「验证（2026-11-30）」。

### 验证（2026-11-30）

- 纯函数：`pnpm test:obstacle-window`（新增共享沿墙线有限墙段裁剪、斜墙投影与窗一致的断言）、`pnpm test:layout-facilities`（新增 50/600mm 边界、越界拒绝、超范围持久化回退默认的断言）通过。
- UI（模拟 API）：`pnpm e2e:layout-regions`（踢脚线拖绘贴墙、点位标注、宽度/深度 600/50 限制内编辑）、`pnpm e2e:space-obstacles`（窗「窗」文字标注、窗线拖动/改长/删除恢复）均通过。运行环境：本机无 Playwright 浏览器，用 `PLAYWRIGHT_EXECUTABLE_PATH` 指向系统 Edge 无头运行；脚本基建同步修正——mock 补项目列表（原 `data:null` 让工作台报错）、localStorage 按 `rsdp-office-v01` 前缀读取（认证作用域命名）、踢脚线贴墙断言改为对实际空间多边形各边求距、space-obstacles 在标注用例前切出自动布局页清空排版预览（半透明预览家具会盖住墙边阻挡窗线拖动，此前脚本因启动即失败长期未真正运行）。
- `pnpm build`（`node node_modules/nuxt/bin/nuxt.mjs build`）通过；本轮未执行 Java/CAD 与真实业务验收。

## 2026-11-30 电源/弱电改为复用电箱的占地矩形

用户要求电源/弱电复用电箱的可调大小交互并显示名称。本轮修订：

- `facilityShape`：POWER_OUTLET / DATA_OUTLET 由 `point` 改为 `polygon`，直接复用电箱（ELECTRICAL_BOX）的全套交互——拖绘矩形创建、选中后四角点拖调大小、整体拖动移动、名称文字标注（`facility-label-<id>`，默认显示「电源点位」「弱电点位」，改名后同步）。删除单击放置的 `placePointFacility` 与编辑卡的宽/深数字输入（上一节同日的 sizeMm 编辑方案）。
- 大小范围沿用 50–600mm 契约：`facilityProblem` 对电源/弱电的占地包围盒边长统一校验（电箱/消防设施等占用型不受限）；拖绘或角点调整越界时保存被拒绝并提示。
- 旧数据迁移：`sanitizeFacilities` 把旧版单点点位（pointsMm 仅 1 点）迁移为以点为中心的小矩形，沿用当时合法的 sizeMm 标记尺寸，超范围回退默认 150×150mm；迁移后尺寸由轮廓表达，sizeMm 不再写出。两点残损旧数据无法迁移，丢弃。
- 排版提示语义不变：电源/弱电被家具压住仍提示「接线或检修位置被遮挡」（按 kind 而非 shape 判断）；白模预览对旧 point 数据保留渲染分支，新数据按 polygon 与电箱同路径。

### 验证（2026-11-30，占地矩形修订）

- 纯函数：`pnpm test:layout-facilities`（7 组断言全部按新契约重写：shape 分类、自身轮廓占地、边长 49/601 越界拒绝与 50/600 边界、电箱不受点位边长限制、旧单点迁移默认/沿用/回退、新版四点原样保留）通过；`pnpm test:obstacle-window`、`pnpm test:white-model` 回归通过。
- UI（模拟 API）：`pnpm e2e:layout-regions` 通过——电源点位拖绘矩形创建（shape=polygon、4 顶点）、显示「电源点位」名称标注、拖 `facility-vertex-2` 角点调整大小、改名后标注同步为「地插A」；`pnpm e2e:space-obstacles` 回归通过。运行方式同前（`PLAYWRIGHT_EXECUTABLE_PATH` 指向系统 Edge）。
- `pnpm build`（`node node_modules/nuxt/bin/nuxt.mjs build`）通过；未执行 Java/CAD 与真实业务验收。

## 2026-11-30 电源/弱电实心色块 + 角点等比缩放

用户反馈：电源/弱电要保留原来的实心色块外观（不要电箱式虚线半透明），且角点调整大小要等比。

- 渲染：电源/弱电的占地多边形恢复实心填充（`fill` 为类别色不透明、白/深灰描边、无 dasharray），电箱/消防设施保持虚线半透明样式不变；名称标注锚点改为色块中心上方（其余设施保持首点左上角）。
- 交互：新增纯函数 `scaleOutletRectMm`（facilities.ts）——锚定被拖角的对角、宽深同比例缩放、两轴钳制在 50–600mm；画布 `facility-vertex` 拖动对电源/弱电走该函数，电箱/消防仍自由改形。创建仍为拖绘矩形（拖出时的宽高比即后续等比缩放的基准比例）。
- `isOutletKind` 导出供画布渲染/交互分支复用。

### 验证（2026-11-30，实心色块与等比缩放）

- 纯函数：`pnpm test:layout-facilities` 8 组断言通过（新增第 8 组：等比保持宽高比、锚定对角不动、放大/缩小方向、上下限钳制、非四顶点返回 null）。
- UI（模拟 API）：`pnpm e2e:layout-regions` 通过——新增实心填充（fill 无透明度后缀）、无虚线描边、角点拖动后宽高比不变、缩放后仍在 50–600mm 的断言；`pnpm e2e:space-obstacles`、`pnpm test:white-model`、`pnpm test:obstacle-window` 回归通过。
- `pnpm build` 通过；未执行 Java/CAD 与真实业务验收。

## 2026-11-30 点位标注改名与标注位置修正

- 默认名称去掉「点位」后缀：POWER_OUTLET → 「电源」、DATA_OUTLET → 「弱电」（facilityLabel 统一改，工具栏、编辑卡、校验提示、排版提示文案同步生效；白模 facilityKindLabel 的「电源插座」为 3D 侧独立文案，未动）。
- 修复标注被色块吞掉：上一版锚点取色块中心，放大后 10px 文字落在实心色块内同色不可见。锚点改为色块顶边中点，标注悬在顶边上方 12/zoom 处（与电箱顶边间距一致），任意缩放级别都可见；未采用块内黑字方案（最小 50mm 色块放不下 10px 文字）。

### 验证（2026-11-30，改名与标注位置）

- 纯函数：`pnpm test:layout-facilities` 8 组断言通过（第 1 组新增「电源」「弱电」无后缀断言）。
- UI（模拟 API）：`pnpm e2e:layout-regions`（标注文字为「电源」）、`pnpm e2e:space-obstacles` 回归通过；`pnpm build` 通过。未执行真实业务验收。

## 2026-12-01 PR #41 评审修复：点位迁移接入读取流程 + 按实际边长校验缩放

- 评审指出 sanitizeFacilities 写了但无调用方，旧单点点位加载后无角点手柄。新增 `migrateLegacyPointOutlets`（facilities.ts），按 migrateLayoutExclusions 同一约定接入 office.ts 两处画布读取入口（localStorage 加载与远端画布加载）。迁移复用 sanitizeFacilities，重复读取不会重复转换。排版确认处理见下方合并修复。
- 评审指出 rotateZone 后设施随轮廓倾斜，轴对齐包围盒把 500×500 误判为 707 超上限、对角线轴分量退化导致 200×200 无法拖角。facilityProblem 改用 `rectEdgeLengthsMm`（相邻边向量长度）校验 50–600mm；scaleOutletRectMm 钳制改用锚点引出的两条邻边实际长度。

### 验证（2026-12-01）

- 纯函数：`pnpm test:layout-facilities` 10 组断言通过（新增第 9 组旋转矩形校验/缩放、第 10 组读取迁移与幂等）。
- UI（模拟 API）：`pnpm e2e:layout-regions` 通过——新增第 17 节旧单点数据全链路：注入旧格式 → 刷新加载即迁移为矩形 → 选中出现四角手柄 → 拖角编辑保存 → 再刷新保留。`pnpm e2e:space-obstacles` 回归通过。
- `pnpm build` 通过；未执行 Java/CAD 与真实业务验收。

## 2026-12-01 PR #41 合并修复

本地草稿、服务端画布和 Plan A/B 切换共用同一套旧数据转换。电源和弱电沿用原标记中心和合法尺寸，首次显示即有四角手柄。只发生点位格式转换时，保留原有排版确认、画布修订和选品状态。正常保存会写回新格式。门洞净空和旧禁放区转换仍按原规则重新核验受影响的排版。

空间核对用原始底图和轮廓核对房间，建筑标注集中到单空间设计页。原有约束仍参与面积及排版校验。新建设施不再提供操作净空输入框，存量净空值继续用于提示。

验证记录

- 前端生产构建和 `test:layout-facilities`、`test:obstacle-window`、`test:white-model` 通过。
- 六项浏览器模拟回归通过。覆盖本地草稿读取、服务端旧画布首次加载、Plan B 的四角手柄及既有排版确认、建筑标注、空间核对、主工作流和冒烟。
- Java 画布保存、排版校验和空间复核专项 47 项通过。真实项目与正式效果图未联测。
