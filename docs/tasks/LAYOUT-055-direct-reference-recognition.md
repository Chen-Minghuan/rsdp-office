# LAYOUT-055 紫色按钮直调参考识别并自动应用

状态：已实现；构建、纯函数、参考识别专项与主工作流模拟 UI 通过；排版规划存在既有失败，真实模型验收未执行
日期：2026-12-10
基线/交付版本：`zwx/feat-recognize` 工作区，未提交
关联：[LAYOUT-043](LAYOUT-043-reference-and-mixed-layout.md)、[LAYOUT-049](LAYOUT-049-clear-and-recognize.md)、[LAYOUT-051](LAYOUT-051-reference-panel-sidebar.md)、[LAYOUT-053](LAYOUT-053-reference-scale-context.md)、[LAYOUT-054](LAYOUT-054-reference-orientation-evidence.md)

## 目标与验收

用户点击组合布局参数区的紫色「参考原图摆位」后，直接裁图并调用真实 recognize 接口，不再打开独立参考面板，也不再要求选择布局类型或家具图例。识别成功后直接校验并应用可靠家具，不保留待确认标记；低可信项跳过并提示数量，不能改写成人工确认。

- [x] 删除 `LayoutReferencePanel.vue`，识别生命周期迁入 `MixedAutoLayoutPanel.vue`。
- [x] 按钮使用主题紫色，无布局类型或家具图例选择门槛；仍发送全量动态图例 hints 与实际空间比例上下文。
- [x] 空间外扩 120 mm、截断到原图边界、最长边不超过 1600 px 的 PNG 裁图逻辑迁入可复用工具。
- [x] 非空画布须显式确认清空；识别中可取消，跨页面任务可恢复。
- [x] 自动应用前过滤 low，其余家具跨功能进入画布，并复用轮廓、约束、重叠和通道校验。
- [x] 任务增加来源签名，覆盖空间几何、校准、障碍、布置区和图纸版本；来源或排版变化、取消后的旧结果均不能落地。
- [x] 删除仅为独立面板待确认标记服务的画布草稿链；普通家具与尺寸标注 `reference` 工具保留。

## 当前实现

### 请求与裁图

`MixedAutoLayoutPanel.vue` 捕获当前楼层、空间、分析版本、方案与家具排版签名，读取当前图纸栅格并调用 `createLayoutReferenceCrop()`。裁图世界范围用于把 recognize 返回的归一化 bbox 换算为毫米几何；上传 PNG 的像素尺寸与裁图毫米范围共同生成 `spaceContext`，不把房间宽深误当成裁图比例。

请求继续复用 `useLayoutReferenceStore.runRecognition()`、运行令牌、sessionStorage 任务持久化、取消和写入门禁。接口契约不变：

- `GET /api/v1/office/floors/{floorId}/layout-reference/source`
- `POST /api/v1/office/floors/{floorId}/layout-reference/recognize`

### 自动应用与证据

任务完成后核验任务键、分析版本、来源签名和家具排版签名。应用前过滤 `confidence === 'low'`，使用 `includeOtherCategories: true` 构造参考布局，复用 `referenceLayoutSnapshot()`、`confirmedLayoutProblem()` 与 `store.applyLayoutProposal()`。原图摆位间距固定为 `{ wallMm: 0, aisleMm: 0, gapMm: 0 }`，不套用自动组合净距。

可靠项保留识别估计来源、分析 ID 和 revision，不伪造人工确认；低可信项只计入跳过提示，不写入画布。全部低可信、无有效家具、冲突、来源过期或排版变化时不写入，并显示原因。成功任务清除，避免跨页面恢复时重复应用。

### 删除的旧交互

独立面板、线稿图例选择、识别标记人工确认、补录家具、参考草稿拖动/旋转/删除及「应用当前方案」入口已删除。`LayoutReferenceEditing` 仅作为任务内部 crop 快照保留，避免无关的 sessionStorage 格式迁移。

## 验证记录

| 日期 | 环境 | 命令或操作 | 实际结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-10 | Nuxt 生产构建 | `pnpm --dir frontend build` | 通过 | 真实运行时与模型 |
| 2026-12-10 | Node 纯函数 | `pnpm --dir frontend test:layout-reference-task` | 通过：任务键/快照、排版与来源签名、尺度上下文、120 mm 边距、边界截断和 1600 px 输出限制 | 浏览器图像解码 |
| 2026-12-10 | Node 纯函数 | `pnpm --dir frontend test:mixed-layout` | 通过：保留底层 low 拒绝防线，新增预过滤 low 后跨功能自动应用 | 真实模型 |
| 2026-12-10 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:preview-drag` | 通过：紫色按钮无选择直调、清空确认、跨页面恢复且只自动应用一次、全功能识别、低可信跳过、方向与来源写入、旋转家具尺寸回归、失败/全 low 不写入、排版变化防覆盖、取消/写入门禁和方案隔离 | 真实后端与模型 |
| 2026-12-10 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:workflows` | 通过：导航、上下文、筛选、分页、只读详情、旧路由、历史、重试、空/错误状态和响应式布局 | 参考识别专项 |
| 2026-12-10 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:layout-planning` | 未通过：停在既有「undo restores associated selections」，`CART-OLD` 未恢复；与 LAYOUT-051 已记录失败一致，本轮未修改撤销/购物车逻辑 | 后续排版规划场景 |
| 2026-12-10 | 文档与差异 | 相对文件链接检查、`git diff --check` | 本次 9 个变更文档链接通过；差异无空白错误，仅有 LF→CRLF 提示。全量 docs 检查另发现 14 个既有截图文件缺失，均不在本次变更文档 | 缺失截图的历史验收证据 |

默认 Playwright Chromium 未安装，浏览器回归使用本机 Chrome。测试请求均拦截 API，不能作为真实 Qwen 准确率或正式业务验收证据。

## 交付边界

未修改后端接口、数据库或 CAD 服务；本轮不重复运行 Java/CAD 全量测试。未执行独立 lint/typecheck、统一 CI、真实后端联调、真实 Qwen 或用户图纸业务验收，未提交或部署。
