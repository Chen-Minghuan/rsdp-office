# LAYOUT-055 紫色按钮直调参考识别与草稿确认

状态：已编码待验证（真实模型与样本业务验收未执行）

更新日期：2026-12-12
负责人：Claude Code

基线：`1a7d061e`。评审修复随 [PR #96](https://github.com/Chen-Minghuan/rsdp-office/pull/96) 交付。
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
- [x] 草稿项右键打开共用单件尺寸弹窗，可改毫米宽深、换内置图例、水平镜像、复制、旋转 90°/任意角度及删除；只修改草稿，任意角度保持本地宽深。
- [x] 草稿重叠双方及超出当前空间轮廓的项实时显示与正式画布一致的红色虚线描边；拖动解除冲突后立即移除。
- [x] 只有显式应用才执行完整校验并跨功能写入；未确认 low、重叠、越界、障碍、布置区、通道或来源过期时保留任务和草稿。
- [x] 任务保留来源签名、排版签名、方案作用域和运行令牌；来源或排版变化、取消后的旧结果均不能落地。
- [x] 普通家具与尺寸标注 `reference` 工具保留；不恢复手工补录、家具类型选择或模板修正下拉框。

## 当前实现

### 请求与裁图

`MixedAutoLayoutPanel.vue` 捕获当前楼层、空间、分析版本、方案与家具排版签名，读取当前图纸栅格并调用 `createLayoutReferenceCrop()`。裁图世界范围用于把 recognize 返回的归一化 bbox 换算为毫米几何；上传 PNG 的像素尺寸与裁图毫米范围共同生成 `spaceContext`，不把房间宽深误当成裁图比例。

空间已有家具时，清空确认会绑定当前楼层、方案、空间、底图和画布修订。准备好有效裁图后再次核对，再清空并启动识别。读取或裁切失败、准备期间取消、切换到其他空间或排版修订变化均保留原有家具和购物车。

请求继续复用 `useLayoutReferenceStore.runRecognition()`、运行令牌、sessionStorage 任务持久化、取消和写入门禁。接口契约不变：

- `GET /api/v1/office/floors/{floorId}/layout-reference/source`
- `POST /api/v1/office/floors/{floorId}/layout-reference/recognize`

### 固定图例宽深的提示词约束（2026-12-11）

提示词要求模型选定一条图例记录后，使用其固定 `widthMm/depthMm`：有有效 `spaceContext` 时按方向和 crop 计算归一化 bbox 宽深，保持可见家具中心；同一 `templateId` 多规格只能选一条，不得按图上绘制大小、遮挡或截断缩放。缺少实际尺度时结果低可信且不能保证固定毫米尺寸。示例 bbox 已按假设尺度与图例规格保持一致。

后端透传模型 bbox，前端按 `bbox × crop` 换算。实际尺度缺失或校验失败时，后端统一把结果标为 low，由用户逐件核对。固定宽深仍由提示词约束，真实 Qwen 是否遵守仍需固定样本验收。

### 草稿生命周期与跨页恢复

任务完成后先核验任务键、分析版本、来源签名和家具排版签名。布置区仅改名、显隐或设主时，来源签名保持有效。启用布置区的实际几何变化仍会使旧结果失效。第一次消费时把 `record.marks` 全部深拷贝到 `LayoutReferenceEditing`，包括 low；不会调用 `store.applyLayoutProposal()`。`consumed + consume()` 保证原始结果只消费一次。

草稿确认、拖动、旋转和删除通过 `syncEditing()` 保存到任务快照；同步不推进 `updatedAt`，避免恢复 watch 循环。跨页面返回时只恢复编辑快照，不重新合并原始识别项，也不覆盖用户调整。取消草稿会清除任务且不写正式家具；应用失败不会清除任务或草稿。

### 画布编辑与证据

`canvas.vue` 和 `DesignWorkflowSidebar.vue` 传递同一份 `referenceEditing` 模型。`CanvasBoard.vue` 的 `reference-canvas-layer` 使用 `referenceFurniture()` 渲染草稿，支持点击选择、拖动吸附、空格/按钮旋转以及 Delete/Backspace 删除。拖动在松手时把世界毫米位移除以外扩裁图宽深，写回归一化 bbox；拖动中心不得离开房间。

草稿重叠和越界分别复用 `furnitureOverlapPairs()` 与正式摆放的空间包含校验，斜向家具按旋转后的占地多边形检查：任一重叠对的双方，以及未完整落入当前空间多边形的项，都显示 `2px / zoom` 的 `#b74032` 红色虚线描边。检测读取拖动中的实时位置，因此解除重叠时双方描边同步消失。该视觉提示不提前写正式家具，也不替代显式应用时的完整重叠、边界和约束校验。

显式确认只把选中的 low 改为 manual；拖动或旋转同样只修改实际操作项。最终 `layoutReference.evidence` 对 manual 记录 `MANUAL`，未编辑的 high/mid 保持 `ESTIMATED`，并保留分析 ID 和 revision。

右键草稿项会选中该项并打开共用的 `CanvasFurnitureSizeDialog.vue`。弹窗在草稿模式下调用 `mixedLayout.ts` 的纯编辑函数，支持毫米宽深、参考识别范围内的内置图例替换、水平镜像、复制、90°/任意角度旋转及删除，不调用正式家具的 store 写操作，也不修改商品或购物车。图例替换同步可应用的功能分类；自定义图例不进入草稿替换列表。弹窗始终编辑打开时的标记，失焦提交旋转后也保留用户尚未提交的宽深。S04 中背转椅的程序化白模使用二维线稿的基准朝向。

草稿仍保存归一化旋转后 bbox；编辑时另外保留 `localWidthMm/localDepthMm`，避免任意角度旋转后仅凭 bbox 重建图元而改变本地宽深。镜像保存为可选 `mirrorX`。改尺寸与正式家具一致，固定旋转后占地的左上锚点；复制和编辑产生的冲突继续显示红边并留待显式应用时校验。所有实际操作项记为 manual，跨页编辑快照保留这些字段；删除草稿不提示正式画布撤销。

### 显式应用

「应用当前方案」重新检查当前任务、空间、图纸版本、来源签名和空画布排版签名，再基于点击时的最新草稿创建 `LayoutReference`。使用 `includeOtherCategories: true` 构造参考布局，复用 `referenceLayoutSnapshot()`、`confirmedLayoutProblem()` 与 `store.applyLayoutProposal()`。原图摆位间距固定为 `{ wallMm: 0, aisleMm: 0, gapMm: 0 }`，不套用自动组合净距。

`snapshot.problem`、完整冲突校验或正式写入任一失败时，只显示原因并保留当前草稿。成功后才清除草稿和任务，防止跨页重复应用。

### 不恢复的旧交互

独立 `LayoutReferencePanel.vue`、布局类型/家具图例选择、手工补录及模板修正入口保持删除。内联确认区和画布草稿层不是独立面板；LAYOUT-051 仍只记录历史侧栏接管实现。

## 本轮验证记录

| 日期 | 环境 | 命令或操作 | 实际结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-12 | PR #96 独立工作树 / JDK 21 / Node | `mvn -f backend/pom.xml test`、`pnpm build`、`test:mixed-layout`、`test:layout-reference-task`、`test:layout-planning`、`test:reference-layouts`、`test:layout-references`、`test:furniture-footprint`、`test:furniture3d`、`test:white-model` | Java 743 项，0 失败、0 错误、77 跳过。前端构建及八项纯函数测试通过，含无效尺度降级、斜向家具边界和 S04 白模朝向。 | 真实 Qwen、固定图纸样本业务验收 |
| 2026-12-12 | 同步 PR #98 后 / 本机 Chrome / 模拟 API | `e2e:preview-drag`、`e2e:layout-planning`、`e2e:multi-furniture`、`e2e:single-space`、`e2e:auto-layout`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:furniture-selection-badges`、`e2e:catalog-selection` | 九项通过。参考专项追加验证底图失败保留家具、布置区改名和显隐后恢复草稿、弹窗定向编辑及旋转后保留待提交宽深。 | 真实后端、Qwen 与业务验收 |
| 2026-12-12 | 修复分支及 `main` 基线 `d547b63e` / 本机 Chrome / 模拟 API | `e2e:white-model`、`e2e:layout-regions` | 两项在修复分支与主线基线均停在相同位置。白模脚本的画布保存 mock 返回 `null`，布置区脚本仍使用旧的撤销按钮选择器。 | 失败位置之后的断言 |
| 2026-12-11 | 当前工作区 / JDK 21 / Node / 模拟模型与纯函数 | `JAVA_HOME=D:/Java/jdk-21 mvn -f backend/pom.xml test`；`pnpm build`；`test:mixed-layout`、`test:layout-reference-task`、`test:layout-planning`、`test:reference-layouts`、`test:layout-references` | Java 全量 743 项，0 失败、0 错误、77 跳过；前端生产构建与五项纯函数测试通过。构建仅有既有重复导入和 chunk 大小警告 | 真实 Qwen、数据库业务验收、独立 lint/typecheck |
| 2026-12-11 | 当前工作区 / 本机 Chrome / 模拟 API | `e2e:preview-drag`、`e2e:multi-furniture`、`e2e:single-space`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:layout-planning`、`e2e:auto-layout` | 全部通过；排版规划完整执行到组合生成/应用、撤销、候选和自动清空，不再停于原购物车断言 | 真实后端、Qwen 与业务验收 |
| 2026-12-11 | 测试入口维护 | 排版规划购物车/页签/窄屏断言、单空间画布保存 mock、自动布局权限与模块选择器 | 初次失败分别定位为购物车 POST 未返回 CartDto、切空间/刷新后未恢复自动布局页签、1100px 既改纵向布局仍要求首屏可见、推荐前保存画布返回 null，以及自动布局 mock 缺少 EDIT 权限和仍使用已删除的模块选择器；修正 mock 和断言后上述专项通过，生产代码未改 | 初次失败输出保留在本轮会话记录 |
| 2026-12-11 | 当前工作区 / 文档与差异 | 10 份相对 `main` 有变更的 Markdown 相对链接检查；`git diff --check` | 链接目标均存在，差异无空白错误 | 历史未变更文档与截图不在本轮检查范围 |
| 2026-12-11 | JDK 21 / 模拟模型 | `mvn -f backend/pom.xml -Dtest=QwenVisionClientTest,OfficeLayoutReferenceControllerTest test`；`mvn -f backend/pom.xml test` | 定向 42 项通过；全量 727 项，0 失败、0 错误、67 跳过；请求提示词包含固定图例宽深、中心保持、方向换算、禁止缩放及无尺度降级，响应 bbox 仍原样透传 | 真实 Qwen 是否遵守、真实图纸尺寸与业务效果 |
| 2026-12-11 | 文档与差异 | 6 份变更 Markdown 相对链接检查、`git diff --check` | 链接均存在，差异无空白错误；仅 LF→CRLF 提示 | 历史未变更文档不在本轮检查范围 |
| 2026-12-10 | Nuxt 生产构建 | `pnpm --dir frontend build` | 通过；仅既有重复导入和 chunk 大小警告 | 真实运行时与模型 |
| 2026-12-10 | Node 纯函数 | `pnpm --dir frontend test:layout-reference-task` | 通过：任务键/快照、low 保留与深拷贝、排版/来源签名、尺度上下文和裁图限制 | 浏览器图像解码 |
| 2026-12-10 | Node 纯函数 | `pnpm --dir frontend test:mixed-layout` | 通过：low 阻断、manual 证据、跨功能应用、旋转中心/归一化宽深和删除选择状态 | 真实模型 |
| 2026-12-11 | Nuxt 生产构建与 Node 纯函数 | `pnpm --dir frontend build`、`test:mixed-layout`、`test:layout-reference-task` | 最终代码通过；覆盖右键编辑函数、旋转后改尺寸锚点、30° 任意角度保持本地宽深、换图例分类、镜像、复制、manual 证据和任务快照 | 真实模型 |
| 2026-12-11 | 本机 Chrome / 模拟 API | `e2e:preview-drag`、`e2e:multi-furniture`、`e2e:single-space`、`e2e:workflows`（均使用本机 Chrome 环境变量） | 最终构建通过；专项实际右键打开草稿尺寸弹窗，逐项操作尺寸、镜像、90°/30° 旋转、换图例、复制和删除，确认正式家具仍为 0、跨页快照保留且应用后证据正确；正式家具弹窗和主工作流回归通过 | 真实后端、Qwen 与业务验收 |
| 2026-12-11 | 本机 Chrome / 模拟 API | `PLAYWRIGHT_EXECUTABLE_PATH=C:/Program Files/Google/Chrome/Application/chrome.exe pnpm --dir frontend e2e:preview-drag` | 此前草稿恢复版本通过：重叠双方和越界草稿显示红边，拖动解除重叠时双方红边实时消失；两个 high bbox 重叠时正式家具为 0，应用失败保留草稿，调整后应用 6 件；low 确认/删除、manual/estimated 证据、跨页不重复消费、全功能识别、方向、失败/全 low、过期结果、取消/写入门禁和方案隔离 | 真实后端与模型 |
| 2026-12-11 | Browser pane | 独立 3011 `preview_start` | Nuxt 登录页可启动；真实 API 返回 503/401，未进入业务画布。未停止用户已有 3001 服务，本次 3011 服务已关闭；右键交互由上述生产构建与模拟 API 浏览器专项覆盖 | 真实登录与业务画布 |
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

本轮补测未修改生产代码、后端接口、数据库或 CAD 服务；已重新执行 Java 全量测试，CAD 未改动故未运行。未执行独立 lint/typecheck、统一 CI、真实后端联调、真实 Qwen 或用户图纸业务验收，未提交或部署。当前 shell 未配置 `DASHSCOPE_API_KEY`，因此真实模型验收仍待具备配置和固定样本后执行。
