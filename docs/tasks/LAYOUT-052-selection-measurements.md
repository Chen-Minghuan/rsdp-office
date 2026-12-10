# LAYOUT-052 一次性测距

状态：已实现，待真实画布视觉验收
更新日期：2026-12-10

设计师点击工具栏「测距」，依次点击两个物体。画布显示两个物体占地边沿的最短净距，两个物体沿原有图形边缘显示绿色描边。结果显示后再次点击任意物体或画布空白处，清除读数与高亮并退出测距。Esc 也可提前退出。

支持家具、预览家具、设施（含折线型踢脚线）、建筑标注、布置区、通道和墙体。测距使用毫米坐标，贴合、重叠或包含时为 0 mm。隐藏设施、隐藏布置区不参与。距离只在当前操作中展示，不写入空间对象。

## 2026-12-09 任意两对象测距与墙体吸附（PR #84 评审修复）

评审反馈：踢脚线会占用测距端点却无读数。根因是 `facilityFootprintRing` 对折线设施返回 null，踢脚线不在测距目标清单内，但点击处理不看形状照样登记端点。

测距目标几何从单一「闭合占地环」泛化为「闭合环 + 开口折线」两类：环↔环保留包含判 0，涉及折线的组合统一走线段-线段最短距离（复用 `segmentDistance`）。踢脚线折线直接作为目标，标签显示「踢脚线」；墙体按 `zoneRing` 每条边拆为独立目标（id 为 `空间id#wall-边序号`），点哪面墙测哪面。点击墙边带吸附：距最近墙边 16 屏幕像素内才登记，超出阈值不动作；被测墙边贴合墙线画绿色描边。

验证：`frontend/scripts/test-object-measurements.mjs` 覆盖折线设施入目标、墙边目标、环↔折线、折线↔折线、贴墙为 0 与点到线段距离；新增 `frontend/scripts/e2e-measure-anything.mjs` 专项（模拟 API + 独立预览服务）实测踢脚线↔家具出读数、家具↔墙吸附与墙边绿色描边、踢脚线↔墙，截图见 `output/measure-anything/`；`pnpm build`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke`、`git diff --check` 通过。真实多空间画布人工验收待执行。

实现位于 `frontend/app/components/OfficeCanvas/CanvasBoard.vue`、`MeasureLinks.vue` 和 `frontend/app/utils/objectMeasurements.ts`。`frontend/scripts/test-object-measurements.mjs` 覆盖几何距离、临时两对象读数与端点缺失。旧空间数据可能含有 `measureLinks` 字段，类型保留以便读取旧记录，但界面不显示旧常驻连线。

待验收：真实画布逐类点击与绿色描边视觉效果。

## 2026-12-10 墙吸附坐标修复、通道高亮与覆盖优先

实测发现两个问题并修复：

1. **墙吸附无效**：`pinMeasureWallNear` 此前对指针坐标做了 `y * yFactor` 翻转，但 `point(e)`（canvasPointerWorld）与 `zone.polygon` 同属画布渲染坐标系，翻转后点击点与墙边永远相距数千毫米、超出 16px 容差，真实画布点墙无反应。去掉翻转后指针直接与多边形边比较。
2. **通道不变绿**：通道高亮此前用 Tailwind `ring-[3px] ring-green-600` 类组合，实际计算样式 box-shadow 为 none（类未生效）。改为 `channelStyle` 内联 `3px solid #16a34a` 边框，与选中态一致可靠。
3. **被覆盖的墙不可测**：通道/布置区等大面积元素贴墙时完全遮挡墙边点击。新增优先级规则——测距模式下点击距墙边 16 屏幕像素内时，通道/布置区让位给墙边吸附；家具、设施、建筑标注（窗/门洞）等精确对象仍优先于墙。

验证：`e2e:measure-anything` 扩展为五组场景（踢脚线↔家具、家具↔墙、踢脚线↔墙、家具↔通道含绿色边框断言、贴墙通道覆盖点击测墙），纯函数测试、`pnpm build`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke`、`git diff --check` 通过；调试过程用浏览器控制台日志定位坐标翻转问题（`WALLSNAP-DIST 3600 [5,-3600]`）。真实多空间画布人工验收待执行。

### 平行边标注落点居中（2026-12-10 实测反馈）

实测反馈「明明有一条中间更直接的线，为什么结果显示在右边那条线」。根因不是端点选错：家具测距用单个旋转外接矩形（非 L 型 `furnitureFootprintRects` 只返回一个矩形，不含椅背装饰环），而是**平行边的最近点不唯一**——距离同为最小值时，枚举顺序可能先命中「角接触」的竖直边端点，标注线便落在端点。

`segmentDistance` 对平行且投影重叠的边对返回重叠段中点解并标记 `centered`；`ringDistance` / `edgeSetDistance` / `targetDistance` 统一用 `betterRingDistance` 比较：距离更小优先，并列时优先居中解。**读数不变，只改标注落点**，家具↔墙、家具↔踢脚线等平行场景标注线落在可视中部。纯函数用例：两矩形平行边距离 50mm 时标注点为重叠段中点 [200,100]→[200,50]。

### 测距交互变更：端点支持底图坐标点，退出改为 Esc（2026-12-10 用户定稿）

原「点任意位置清除并退出」与量底图采点冲突（点空白在两种用途里含义相反）。按用户决定合并为单入口「测距」：端点自动识别对象或坐标点，**点空白不再退出**，退出只走 Esc 或再点工具按钮；已有读数时再点任意位置作为新一次测量的起点。详见 [GEOM-020](GEOM-020-review-underlay-measure.md)。`e2e:measure-anything` 各段退出断言已由「点击清除退出」改为 Esc。

### 第一端点即时显示与悬停预览（2026-12-10 实测反馈）

原实现把第一端点只保存在 `linkPending`，`MeasureLinks` 又只在 `measuredPair` 完成后渲染，导致坐标点第一击没有任何可见反馈。现由 `CanvasBoard.vue` 将待定端点与 `measureHover` 一并传给 `MeasureLinks.vue`：首个坐标点单击后立即画圆点；悬停时通过同一 `linkAnnotationLabels` 计算预览线与实时距离，点↔点预览复用 `snapMeasurePoint` 吸轴，对象↔点预览同样取最短距离。第二点点击后转为正式读数，完成、Esc、退出及指针离开画布均清理相应预览状态。首点未移动时不生成 0 mm 预览。

验证：`node scripts/e2e-measure-anything.mjs` 新增首点圆点、无假 0 mm、水平预览 1,200 mm、第二点定稿、对象到悬停点预览及待定中 Esc 清理断言；纯函数、构建与空间核对两项专项回归通过。

### 点击提示与横纵吸附辅助线（2026-12-10 实测反馈）

测距按钮说明此前使用原生 `title`，只能悬停触发。现改为 `CanvasToolbar.vue` 内的点击提示：点击「测距」时显示，3,000 ms 后自动卸载；重复点击重新计时，组件卸载清理定时器，原生悬停 `title` 移除。提示层 `pointer-events-none`，不遮挡画布采点。

两点标尺的实时轨迹保留主虚线，同时新增屏幕水平/垂直投影组成的 L 形辅助线：斜向显示两条灰色投影，接近水平或垂直 8 屏幕像素内仍由 `snapMeasurePoint` 吸附，对应辅助线绿色加粗，另一零长度分量不画。`MeasureLinks.vue` 在视图旋转时先换算到屏幕方向再构造投影角点，辅助线与实际吸轴方向一致；对象↔对象、对象↔点的最短净距不增加这组辅助线。第二点定稿、Esc 或退出时辅助预览清除。

验证：`e2e-measure-anything` 覆盖悬停无提示、点击出现并在 3.2 秒后消失、水平吸附只有水平轴、斜向同时有横纵辅助线、定稿后清理。构建、两项纯函数、测距专项及空间核对两项回归通过；截图 `measure-toolbar-hint.png`、`ruler-axis-guides.png`、`ruler-preview.png` 已人工查看。

## 2026-12-10 PR #84 二次评审：旋转轮廓、跨房间与通道回选

1. **旋转家具净距**：`collectMeasureTargets` 不再把 `furnitureFootprintRects` 的旋转外接矩形当作实际占地，改用已有 `furnitureFootprintRings`。1000 × 1000 mm、旋转 45° 的家具到点 `[1200, 0]` 的单测读数为 348.53 mm，不再把外接矩形角落的空白误判为占地内 0 mm。
2. **折线被环包含**：新增 `ringPolylineDistance`，先算边线距离；若边线不相交且折线全部顶点位于闭合环内，则整段折线被包含，读数与标注两端均为 0。开口折线自身仍没有内部，不改变折线↔折线规则。
3. **切换空间清理**：`CanvasBoard` 监听 `designZoneId`，清空 `linkPending`、`measureHover`、`measuredPair`，派生的对象与墙边高亮同步消失；不退出测距工具。浏览器用例覆盖待定起点+预览切换、完成读数+墙高亮切换，以及新房间第一次点击只能产生新起点。
4. **通道退出恢复详情卡**：退出连续放置时，除恢复 `selectedChannelIds` 外同步设置 `channelEditorActive`；最后放置的通道存在则回选它，否则回选来源通道。`e2e-channel-copy` 增补详情卡位置值与最后放置通道一致的断言。

测试调试中另修正 `e2e-channel-copy` 的合成菜单事件：显式构造带 `ctrlKey` 的 `MouseEvent`，避免普通 `Event` 丢失修饰键而误取消放置；此修正不改变产品行为。

验证：新增用例先在旧实现上失败，再通过最小实现转绿。最终 `pnpm build`、`test-object-measurements`、`test-review-measure`、`e2e-measure-anything`、`e2e-channel-copy`、`e2e-review-measure`、`e2e-space-review` 与 `git diff --check` 均通过。真实画布旋转家具、跨房间点击与连续复制手感仍待人工验收；改动未提交。
