# LAYOUT-043 原图参考与组合布局

## 工作流

多选功能模块后，组合候选按通行优先、功能分区和沿墙收纳比较。经理办公室供主管桌和高管桌比较。组合算法尝试横纵向、相邻墙边与多个摆位，在当前轮廓、建筑约束、启用布置区及通道内保留可行分支。普通需求最多保留三个部分布局分支，高容量探索有上限，结果不作为核准容量。

候选先比较办公工位或套数的缺口和功能覆盖，再比较入口到主要家具的采样通路、椅后与柜前净空，最后比较分支 cost。组合面板不再提供综合评分排序，固定使用默认 legacy 口径；共享引擎仍保留 balanced 能力供单模块等调用方显式选择。图层对照中没有标注门洞时显示入口待核验。家具占地比仅辅助比较。单模块原有三档候选仍可使用。

「参考原图摆位」是组合布局参数区的紫色按钮。点击后直接读取当前楼层和分析版本的已存图纸，使用画布毫米变换裁出房间并调用「识别原图家具」recognize 接口；已校准 PNG、JPEG、WebP、PDF 或 CAD 的栅格预览可以作为来源。用户无需另选布局类型或家具图例，请求自动携带全部受支持图例及实际空间比例。

识别任务跨页面保留，完成后在当前空间、图纸版本和排版未变化时把全部有效结果（包括 low）放入可编辑参考草稿，不自动写正式家具。用户可在画布选择、拖动、旋转或删除草稿项，也可右键打开共用尺寸弹窗，修改毫米宽深、换内置图例、水平镜像、复制、旋转 90°/任意角度或删除；这些操作只更新草稿并记录 manual，任意角度旋转保留本地宽深。low 须逐项确认或删除，确认、拖动和其他编辑只把实际操作项记为 manual。重叠双方与超出当前空间轮廓的草稿实时显示红色虚线，拖动解除重叠后同步移除。用户点击「应用当前方案」后才校验实体重叠、空间轮廓、布置区、建筑约束和通道；失败保留任务和草稿，成功后才跨全部功能写入正式画布。自动组合间距不用于原图摆位，实例记录分析 ID、版本及 MANUAL/ESTIMATED 来源，具体 SKU 仍在确认排版后绑定。

## 接口与校验

- `GET /api/v1/office/floors/{floorId}/layout-reference/source?analysisId=…&revision=…` 返回有访问权的当前图纸栅格。
- `POST /api/v1/office/floors/{floorId}/layout-reference/recognize` 接收同一分析版本和 PNG 裁图，可选 `hints`（图例名称/参考尺寸）与 `spaceContext`（裁图毫米宽深、房间宽深/净面积）。后端按裁图毫米与准备后图像像素计算 mm/px 并注入提示词；比例不一致、面积量级不可能或字段非法时整体降级为无比例识别。返回仍是裁图归一化家具框、方向、分组和置信度，不增加毫米字段。沿用 `DASHSCOPE_API_KEY` 和现有视觉模型配置。见 [LAYOUT-053](LAYOUT-053-reference-scale-context.md)。
- 新组合记录 `layoutPreferences.mixed.spacing` 与家具 `mixedBundleId`。组合面板不再提供离墙、不同功能组间组合净距和距保留家具净距的自定义输入，新组合固定使用 `OFFICE_LAYOUT_SPACING`（离墙 0、组合净距 900、距保留家具 0 mm）。默认间距在生成、拖动提示、应用、确认和 Java 保存核验中使用相同口径；算法仍接受显式间距入参，已保存的历史布局沿用各自间距校验。
- 通路和椅后／柜前活动区是候选比较和现场复核指标。采样宽度为策略值，精确建筑通行另行核验。

## 验证范围

专项覆盖副总办公室尺寸、1 套办公桌椅计 1 个工位、净距随参数变化、原图方向和毫米量测、低置信度过滤、超界及通道约束。识别服务的 UI 与 Java 专项使用模拟 API，实际百炼模型输出和用户原图业务验收待执行。

- 前端构建 `pnpm build` 通过。
- 算法 `pnpm test:mixed-layout`、`pnpm test:layout-planning` 通过。
- UI mock `pnpm e2e:preview-drag`、`pnpm e2e:layout-planning`、`pnpm e2e:module-recommendations`、`pnpm e2e:workflows` 和 `MOCK_API=1 pnpm e2e:smoke` 通过。首次专项含原图识别预填、低置信度结果人工确认、补录额外家具、越界预览拦截和应用快照。
- Java `mvn -f backend/pom.xml test` 共 275 项，272 通过、3 跳过。
- 文档相对链接和 `git diff --check` 通过。

原图参考改为画布内操作后，重新通过前端构建、两组算法、`e2e:preview-drag` 和 `e2e:layout-planning`。专项验证参考面板无弹窗、预设图例、按毫米拖动、点选低置信家具、点放柜子、候选写入；UI 仍使用模拟 API。

参考摆位接入共用的画布拖动和放置预览，「吸附」控制 50 mm 范围内对墙和家具边线对齐，移动时显示引导线。选中家具后通过共用旋转和删除入口处理 `R`、`Delete`、`Backspace` 和画布动作按钮。放置前可按 `R` 调整朝向。

本轮前端构建、`e2e:preview-drag`、`e2e:layout-planning`、`test:furniture-snap` 和 `test:mixed-layout` 通过。UI 使用模拟 API，覆盖拖动吸墙、点放吸墙、引导线、快捷键旋转删除和画布旋转按钮。

参考摆位改为直接应用后，前端构建、`test:mixed-layout`、`e2e:preview-drag`、`e2e:layout-planning` 和 `git diff --check` 通过。专项 UI mock 验证待确认和重叠时留在编辑状态，成功时一次应用、无候选切换、原样保留移动后的办公桌和旋转后的柜子。

已应用的家具在画布单击后打开「产品选型」并滚动到该件的尺寸编辑区。宽深仍按家具本地方向输入，改尺寸时保留旋转后外包占地的左上锚点，校验当前家具与空间边界、约束和其他家具，成功后将本空间排版置为待确认。专项 UI mock 覆盖从已确认排版直接打开详情、90° 贴墙柜从 1200 缩到 1000 mm、越界拒绝和确认失效。

## 2026-12-07 参考编辑期间保留已有家具操作

「参考原图摆位」打开后不再由参考层接管整块画布：已有排版家具恢复可选中、拖动和框选，参考标记仍可点选、拖动与点放；两类选中互斥，删除/旋转按当前选中对象路由。参考模式下单击已有家具不再跳转「产品选型」，避免卸载组合面板导致参考模式退出；拖动仍正常写入排版。滚轮缩放、中键/按住空格平移保持原路径。应用参考方案仍要求画布为空，一键清空入口与识别前置门禁不变。

根因在 `CanvasBoard.vue`：参考层内的全屏 `pointer-events-auto` 遮罩吞掉指针事件，`onPointerDown` 遇到 `activeReference` 提前返回，且拖动增量只从参考标记取被拖对象。修复为移除遮罩、非放置状态继续走普通家具命中/拖动、按拖动来源选择标记或家具数据源，并按当前选中对象分流删除/旋转。

验证：`pnpm build` 通过（既有告警不变）；`pnpm test:furniture-snap`、`pnpm test:mixed-layout`、`pnpm test:layout-reference-task` 通过；`pnpm e2e:delete-modules` 通过；`pnpm e2e:preview-drag` 通过新增的「参考面板打开期间选中、拖动、删除已有家具并撤销恢复、滚轮缩放、中键平移」断言及既有参考标记流程，最终停在既有已知的 `tab-style-recommendation` 超时（见 `docs/status.md` 2026-12-07 GEOM-019 条目，本次改动前即存在）。`pnpm e2e:layout-planning` 使用有效 `OUT_DIR` 执行，通过组合入口、主桌宽深联动和预览不落库断言后，停在既有购物车撤销断言。UI 使用模拟 API，未执行真实后端联调或部署。

参考面板后续改为打开时接管侧栏、默认不选布局类型与图例，并以线稿卡片展示图例尺寸；识别前校验与恢复行为见 [LAYOUT-051](LAYOUT-051-reference-panel-sidebar.md)。

2026-12-10 当前入口为紫色按钮直调识别，全部有效结果进入可编辑参考草稿，处理 low 和重叠后由用户显式应用，见 [LAYOUT-055](LAYOUT-055-direct-reference-recognition.md)；此前独立参考面板、线稿卡片、手工补录及短暂自动应用版本的验证保留为历史记录，不代表当前 UI。

2026-12-11 按用户要求移除组合面板的「离墙距离、组合净距、距保留家具」三个可调输入及可变状态，新组合固定使用 `OFFICE_LAYOUT_SPACING`；算法入参、默认约束、历史布局间距和参考原图全零间距均不变。前端构建、`test:mixed-layout`、`e2e:preview-drag` 通过，预览拖动专项实际断言三个输入均不存在，并继续通过组合生成、拖动、应用及参考识别流程。`e2e:layout-planning` 仍在本改动前已记录的第 198 行「undo restores associated selections」断言失败，未执行到本次组合面板段。浏览器用例使用本机 Chrome 和模拟 API；真实后端/Qwen、业务验收、独立 lint/typecheck 与统一 CI 未执行。

2026-12-11 按用户要求移除组合面板「综合评分排序」开关，`proposal` 不再向 `planMixedLayout` 传 `scoreMode`，`applicationPreferences` 在自动组合和参考原图应用中均剔除该字段，固定使用默认 legacy 排序；共享 balanced 算法及单模块入口不变。前端构建、`test:mixed-layout` 通过；`e2e:preview-drag` 首次因默认 Playwright 浏览器缺失未进入用例，改用本机 Chrome 后通过，实际断言开关不存在、应用后偏好无 `scoreMode`，并回归组合生成/拖动/应用及参考识别。浏览器用例使用模拟 API；真实后端/Qwen、业务验收、独立 lint/typecheck 与统一 CI 未执行。

2026-12-11 分支评审补测：修正排版规划测试的购物车 CartDto mock、切空间/刷新后的自动布局页签恢复和 1100px 窄屏滚动可达断言后，`e2e:layout-planning` 完整通过，实际覆盖本次组合面板的三个间距输入移除、候选生成/应用、撤销及自动清空。同期前端构建、五项布局/参考纯函数测试、`e2e:preview-drag`、`e2e:multi-furniture`、`e2e:single-space`、`e2e:workflows` 与 `MOCK_API=1 e2e:smoke` 通过；Java 全量 743 项，0 失败、0 错误、77 跳过。全部 UI 使用本机 Chrome 和模拟 API，真实后端/Qwen 与业务验收未执行。
