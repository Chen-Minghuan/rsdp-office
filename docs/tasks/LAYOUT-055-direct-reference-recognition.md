# LAYOUT-055 紫色按钮直调参考识别与草稿确认

状态：已实现；构建、纯函数、参考识别专项与主工作流模拟 UI 通过；排版规划存在既有失败，真实模型验收未执行

日期：2026-12-10；2026-12-11 完成草稿恢复验证

基线/交付版本：`zwx/feat-recognize` 工作区，未提交
关联：[LAYOUT-043](LAYOUT-043-reference-and-mixed-layout.md)、[LAYOUT-049](LAYOUT-049-clear-and-recognize.md)、[LAYOUT-051](LAYOUT-051-reference-panel-sidebar.md)、[LAYOUT-053](LAYOUT-053-reference-scale-context.md)、[LAYOUT-054](LAYOUT-054-reference-orientation-evidence.md)

## 目标与验收

用户点击组合布局参数区的紫色「参考原图摆位」后，直接裁图并调用真实 recognize 接口，不打开独立参考面板，也不要求选择布局类型或家具图例。识别结果先进入可编辑参考草稿，用户处理低可信项和位置冲突后，点击「应用当前方案」才写正式画布。

2026-12-10 早些时候的自动应用版本会把可靠项立即写入正式画布；模型返回的 high bbox 也可能互相重叠，导致应用失败且无法继续调整。本轮恢复中间确认层，但保留紫色直调入口，不恢复独立面板、类型选择或手工补录。

- [x] 删除 `LayoutReferencePanel.vue`，识别生命周期保留在 `MixedAutoLayoutPanel.vue`。
- [x] 按钮使用主题紫色，无布局类型或家具图例选择门槛；仍发送全量动态图例 hints 与实际空间比例上下文。
- [x] 空间外扩 120 mm、截断到原图边界、最长边不超过 1600 px 的 PNG 裁图逻辑保持复用。
- [x] 非空画布须显式确认清空；识别中可取消，跨页面任务和编辑快照可恢复。
- [x] 全部有效识别项（包括 low）只进入草稿；识别成功、跨页恢复和草稿编辑均不修改正式家具。
- [x] 草稿支持选择、毫米拖动、90° 旋转和删除；low 须逐项确认或删除，实际操作项记录 manual，不伪造成 high。
- [x] 只有显式应用才执行完整校验并跨功能写入；未确认 low、重叠、越界、障碍、布置区、通道或来源过期时保留任务和草稿。
- [x] 任务保留来源签名、排版签名、方案作用域和运行令牌；来源或排版变化、取消后的旧结果均不能落地。
- [x] 普通家具与尺寸标注 `reference` 工具保留；不恢复手工补录、家具类型选择或模板修正下拉框。

## 当前实现

### 请求与裁图

`MixedAutoLayoutPanel.vue` 捕获当前楼层、空间、分析版本、方案与家具排版签名，读取当前图纸栅格并调用 `createLayoutReferenceCrop()`。裁图世界范围用于把 recognize 返回的归一化 bbox 换算为毫米几何；上传 PNG 的像素尺寸与裁图毫米范围共同生成 `spaceContext`，不把房间宽深误当成裁图比例。

请求继续复用 `useLayoutReferenceStore.runRecognition()`、运行令牌、sessionStorage 任务持久化、取消和写入门禁。接口契约不变：

- `GET /api/v1/office/floors/{floorId}/layout-reference/source`
- `POST /api/v1/office/floors/{floorId}/layout-reference/recognize`

### 草稿生命周期与跨页恢复

任务完成后先核验任务键、分析版本、来源签名和家具排版签名。第一次消费时把 `record.marks` 全部深拷贝到 `LayoutReferenceEditing`，包括 low；不会调用 `store.applyLayoutProposal()`。`consumed + consume()` 保证原始结果只消费一次。

草稿确认、拖动、旋转和删除通过 `syncEditing()` 保存到任务快照；同步不推进 `updatedAt`，避免恢复 watch 循环。跨页面返回时只恢复编辑快照，不重新合并原始识别项，也不覆盖用户调整。取消草稿会清除任务且不写正式家具；应用失败不会清除任务或草稿。

### 画布编辑与证据

`canvas.vue` 和 `DesignWorkflowSidebar.vue` 传递同一份 `referenceEditing` 模型。`CanvasBoard.vue` 的 `reference-canvas-layer` 使用 `referenceFurniture()` 渲染草稿，支持点击选择、拖动吸附、空格/按钮旋转以及 Delete/Backspace 删除。拖动在松手时把世界毫米位移除以外扩裁图宽深，写回归一化 bbox；拖动中心不得离开房间。完整重叠、边界和约束校验仍在显式应用时执行。

显式确认只把选中的 low 改为 manual；拖动或旋转同样只修改实际操作项。最终 `layoutReference.evidence` 对 manual 记录 `MANUAL`，未编辑的 high/mid 保持 `ESTIMATED`，并保留分析 ID 和 revision。

### 显式应用

「应用当前方案」重新检查当前任务、空间、图纸版本、来源签名和空画布排版签名，再基于点击时的最新草稿创建 `LayoutReference`。使用 `includeOtherCategories: true` 构造参考布局，复用 `referenceLayoutSnapshot()`、`confirmedLayoutProblem()` 与 `store.applyLayoutProposal()`。原图摆位间距固定为 `{ wallMm: 0, aisleMm: 0, gapMm: 0 }`，不套用自动组合净距。

`snapshot.problem`、完整冲突校验或正式写入任一失败时，只显示原因并保留当前草稿。成功后才清除草稿和任务，防止跨页重复应用。

### 不恢复的旧交互

独立 `LayoutReferencePanel.vue`、布局类型/家具图例选择、手工补录及模板修正入口保持删除。内联确认区和画布草稿层不是独立面板；LAYOUT-051 仍只记录历史侧栏接管实现。

## 本轮验证记录

| 日期 | 环境 | 命令或操作 | 实际结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-10 | Nuxt 生产构建 | `pnpm --dir frontend build` | 通过；仅既有重复导入和 chunk 大小警告 | 真实运行时与模型 |
| 2026-12-10 | Node 纯函数 | `pnpm --dir frontend test:layout-reference-task` | 通过：任务键/快照、low 保留与深拷贝、排版/来源签名、尺度上下文和裁图限制 | 浏览器图像解码 |
| 2026-12-10 | Node 纯函数 | `pnpm --dir frontend test:mixed-layout` | 通过：low 阻断、manual 证据、跨功能应用、旋转中心/归一化宽深和删除选择状态 | 真实模型 |
| 2026-12-11 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:preview-drag` | 通过：两个 high bbox 重叠时正式家具为 0，应用失败保留草稿；拖动解除后应用 6 件；low 确认/删除、manual/estimated 证据、跨页不重复消费、全功能识别、方向、失败/全 low、过期结果、取消/写入门禁和方案隔离 | 真实后端与模型 |
| 2026-12-11 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:workflows` | 通过：导航、上下文、筛选、分页、只读详情、旧路由、历史、重试、空/错误状态和响应式布局 | 参考识别专项 |
| 2026-12-11 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:layout-planning` | 未通过：停在既有「undo restores associated selections」，`CART-OLD` 未恢复，脚本第 198 行；本轮未修改撤销/购物车逻辑 | 后续排版规划场景 |
| 2026-12-11 | 文档与差异 | 相对文件链接检查、`git diff --check` | 本次 9 个变更文档链接通过；差异无空白错误，仅有 LF→CRLF 提示 | 历史截图不在本轮检查范围 |

默认 Playwright Chromium 未安装，浏览器回归使用本机 Chrome。测试请求均拦截 API，不能作为真实 Qwen 准确率或正式业务验收证据。

## 自动应用版本的历史验证

以下结果属于 2026-12-10 早些时候“过滤 low 后自动应用”的短暂版本，保留作变更历史，不代表当前草稿交互的验证证据：

- `pnpm --dir frontend build`、`test:layout-reference-task` 和 `test:mixed-layout` 通过。
- 本机 Chrome 的 `e2e:preview-drag` 与 `e2e:workflows` 通过；当时专项验证自动应用、low 跳过和成功后任务清除。
- `e2e:layout-planning` 同样停在既有「undo restores associated selections」，`CART-OLD` 未恢复。
- 当时 9 个变更文档的相对链接通过，`git diff --check` 无空白错误；全量 docs 检查另发现 14 个不在本次变更文档中的历史截图缺失。

## 交付边界

未修改后端接口、数据库或 CAD 服务；本轮不重复运行 Java/CAD 全量测试。未执行独立 lint/typecheck、统一 CI、真实后端联调、真实 Qwen 或用户图纸业务验收，未提交或部署。
