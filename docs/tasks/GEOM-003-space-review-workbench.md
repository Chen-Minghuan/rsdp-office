# GEOM-003 工装平面图空间核对工作台

2026-12-12 空间核对已移除内置工装示例，见[本轮记录](#2026-12-12-移除工装示例)。

2026-10-15 规则更新：用户取消逐空间确认门槛。复核只提示、按需修改后直接排版，当前行为见 [FLOW-002](FLOW-002-advisory-space-review.md)。下文的逐空间确认描述/测试保留为此前实施记录。

状态：部分实现；界面与模拟接口回归通过，真实图纸业务验收未执行。
更新日期：2026-10-14
基线：2413a93 工作区（保留已有 Spatial/Qwen/手动布局等未提交开发）
依据：用户提供的空间核对截图，以及[产品需求](../product-requirements.md)、[数据契约](../architecture.md)。

## 本轮结果

- 上传后的实际入口 `/canvas` 总览改为空间核对工作台：左侧空间名称、毫米宽深/范围、几何净面积和核对状态；中央原图/轻透明多边形；右侧实际尺寸、两点比例校准、图层和透明度。
- `/spatial-canvas` 兼容地址转到同一入口，避免独立演示页与实际上传路径不一致；既有 DesignScene API/store 保留，尚未将该工作台迁移到这些写队列。
- 原图、当前轮廓、原始识别轮廓、标注使用同一相机。适屏读取真实容器尺寸和变换后的底图/几何范围；移除校准后底图漏乘来源矩阵的问题，核对页不再把房间同时画成固定区域外的彩色矩形。
- 图像来源坐标 Y 向下；CAD 服务的几何/预览范围 Y 向上，导入时明确转换为设计副本的 Y 向下坐标，渲染适配到 WORLD_MM。CAD 分支仍复用原服务，没有重复实现解析器。
- 仅当前空间显示顶点；矩形显示两条实际尺寸，异形按边长显示。矩形毫米编辑固定局部左下角；异形通过顶点拖动保留轮廓；净面积从多边形计算。底图与来源副本不随房间编辑变形。
- 修改空间/用途使本空间和发生重叠的邻室取消确认，关联家具取消排版确认、已提交需求失效。全局比例校准影响全部空间。
- 比例未知、轮廓缺失/退化/自交、空间重叠、未逐空间确认时禁止进入排版。地址直达、store 动作和后端画布设计模式保存均有检查；后端读取旧无效设计稿时降为核对模式。
- 数值编辑、拖动、校准、确认、示例替换可撤销；本地草稿保存设计多边形与来源比例。重复加载同一 analysisId 不重导入覆盖编辑；新的来源应用将底图与几何一起纳入撤销快照。
- 默认无项目时提供 12 空间工装演示，显式标注 DEMO。已有项目/空画布不自动插入演示区域；旧 px 草稿缺少可靠几何/比例时显示待补充，不猜测实际毫米值。

## 数据与边界

复用现有 Office Canvas 对象 JSON，新增 ZoneObject 可选字段：
`reviewUnit`、`sourceAnalysisId`、`sourceYAxis`、`sourcePolygon`、`mmPerSourceUnit`、`evidenceKind`。
`polygon` 是当前设计轮廓，`sourcePolygon` 是导入时统一方向后的来源副本；FloorPlan 原始 rooms/previewBounds 保留原协议方向。
`x/y/w/h` 用于兼容旧排版与定位，不能替代异形面积。没有明确 evidenceKind 的旧识别响应按 ESTIMATED 展示。

后端 OfficeCanvasReviewPolicy 核验提交的空间状态、毫米标记、ID、轮廓合法性和空间重叠；不是已完成 DesignScene 不可变整体确认快照/幂等回执的证明。
当前工作台草稿仍使用 Office Canvas 保存与浏览器本地来源信息；数据库集成、跨设备来源恢复、409 写队列、完整确认版本快照仍属 FLOW-001/GEOM-001。
家具排版后续的异形避障/通道/商品需求解耦没有在本轮实现。
真实模型识别质量与图纸原始轮廓是否准确，须用真实样本另行验收；同一坐标变换不保证识别候选本身已正确。

## 验证记录

| 检查 | 实际结果 | 范围 |
| --- | --- | --- |
| `pnpm build` | 通过；已有重复自动导入警告仍存在 | Nuxt 生产构建；未运行独立 lint/typecheck |
| `pnpm e2e:space-review` | 通过，脚本自动启动/关闭独立预览服务 | 模拟 API：底图角点与轮廓一致、缩放不改几何、图层开关、毫米编辑/撤销、重叠拦截、逐空间确认/阶段门禁、图片校准、L 形拖动、刷新恢复、CAD Y 轴/偏移、390px 布局 |
| `pnpm e2e:vision` | 通过 | 既有图片/PDF 上传页；模拟 API，未调用百炼 |
| `MOCK_API=1 BASE_URL=http://127.0.0.1:3012 OUT_DIR=/tmp/rsdp-review-smoke pnpm e2e:smoke` | 通过 | 生产预览，隔离接口；空间复核 → 排版 → 选品/清单现有演示流程 |
| `BASE_URL=http://127.0.0.1:3012 OUT_DIR=/tmp/rsdp-review-workflows pnpm e2e:workflows` | 未通过 | 商品详情步骤等待旧 button/弹窗；当前商品页使用 NuxtLink 到详情页，测试尚未更新。尚未执行到该脚本的画布步骤，画布由专项/冒烟独立验证 |
| `mvn -f backend/pom.xml test` | 24 项通过，0 失败/错误/跳过 | 含新增 4 项阶段策略测试：共享边、未复核/未知比例、交叉/重叠、L 形凹口 |
| `git diff --check` / 文档链接检查 | 通过 | 工作区空白与本轮文档本地链接 |
| 真实 PDF/PNG/CAD、数据库集成、CAD 金样本 | 未执行 | 不能用演示或模拟接口截图替代业务验收 |

测试过程最初复用了已运行预览的旧资源清单，出现资源 404；重启专用生产预览后冒烟通过。未停止用户原有的 3000 开发服务。

### 2026-12-03 工具提示与图层菜单

工具栏默认只显示图标与功能名。悬停或键盘聚焦单个工具时显示操作说明与快捷键，浮层不占用画布空间。

空间核对与产品选型共用工具栏「图层」菜单，默认收起。空间核对继续提供原始图纸、底图透明度、设计空间轮廓、实际尺寸标注和原始识别或模板轮廓设置。

前端构建、`e2e:space-review`、`e2e:space-obstacles`、`e2e:product-scheme` 和模拟冒烟通过。浏览器使用模拟 API，覆盖提示、菜单开关、透明度联动和 390px 视口可达性。

本机前端和后端已重启。画布与新版资源返回 HTTP 200，后端健康检查为 `UP`，右侧终端已接上新后端日志。

截图证据（均为模拟或演示）：
[桌面核对](../../frontend/screenshots/space-review/01-review-desktop.png)、
[进入排版](../../frontend/screenshots/space-review/02-layout-gate-open.png)、
[图片校准与编辑](../../frontend/screenshots/space-review/03-image-calibration-edit.png)、
[移动布局](../../frontend/screenshots/space-review/04-review-mobile.png)、
[CAD 方向模拟](../../frontend/screenshots/space-review/05-cad-axis-mock.png)。

## 后续

### 2026-10-16 画布空间统一配色

按用户最新要求，未选中的设计空间统一使用浅黄色填充和黄色虚线，不再按复核状态切换黄/绿配色；选中空间使用浅蓝色填充、蓝色实线和蓝色调节控制点。复核状态仍在列表及属性面板提示，尺寸标注保留。图例同步展示普通空间与当前选中的样式。

`pnpm build`、`pnpm e2e:space-review`（模拟 API）及 `git diff --check` 通过；已查看桌面回归截图，未以模拟图纸替代真实识别验收。构建仍有既有重复自动导入警告。

先用真实 PNG/PDF 核对底图定位与原始自动轮廓质量，再验证数据库保存/刷新和整体确认快照；按既定任务继续完善新 DesignScene API 接入与下游排版几何规则。

## 2026-12-03 空间核对新版本机运行更新

按当前未提交工作区重建前后端。前端 `corepack pnpm build` 和 JDK 21 的 `mvn -f backend/pom.xml -DskipTests package` 通过；沿用开发交接提供的四项模拟回归结果，本轮未重复运行 UI 回归或 Java 测试。

- 独立运行目录：`output/local-runtime/space-review-restart-20261203.atUWhAmM`；8082 Java PID `91272`，3001 Nuxt PID `91274`。
- `/canvas` HTTP 200；页面引用的 11 项 JS/CSS（含当前空间核对及共享图层菜单代码）均 HTTP 200，SHA256 与新构建文件一致；`http://127.0.0.1:8082/actuator/health` HTTP 200、`{"status":"UP"}`。新后端启动段无 ERROR/Exception。
- 重启前两次核对 JVM，没有 `WorkbookPreviewCache$Session` 活实例或正在执行的 Excel 工作簿/材质识别请求，HTTP 工作线程空闲；未操作用户浏览器或提交商品。只向原 3001/8082 PID 发送 SIGTERM；既有 7584/7585/81651/94055 等其他服务进程保留，既有未提交代码未修改。
- 后端实际日志：`output/local-runtime/space-review-restart-20261203.atUWhAmM/backend.log`，与上一轮 `restart-check-20261203.4vOWnPVu/backend.log` 和原 `restart-20261203.JUbY2xH6/backend.log` 共享 inode `17100314`，新进程追加、历史保留。
- 具体阻塞：Orca 界面工具仍返回 `Computer Use was not approved to use Orca`；无法操作或核验右侧「后端运行日志 · 8082」，当前未发现活动的 tail 跟随进程。后端日志持续写入已验证，右侧终端跟随未完成。该终端可执行 `tail -n 80 -F /Users/rooom01/work/rsdp-office/output/local-runtime/space-review-restart-20261203.atUWhAmM/backend.log`。
- 运行副本准备阶段读取全机进程清单遇到非 UTF-8 编码，后续启动检查未及时拦截，造成短暂中断；已改用原始字节保存清单，补齐并校验独立运行文件后恢复，两端最终检查通过。首次失败启动记录保留在运行目录的 `startup-attempt.log`。

构建输出、PID、最终检查 JSON 和重启前诊断保存在运行目录。本轮是本机运行检查，不代表真实空间识别/导入业务验收。

## 2026-12-04 撤销 / 恢复快捷键

空间核对页撤销、恢复按钮旁补充 `Ctrl+Z` / `Ctrl+Y` 提示，快捷键复用 `undoDisabled` / `redoDisabled`：历史为空、描点或画区期间不响应，输入框内保留原生文本撤销，弹层打开时不再操作底层空间。设计画布的同类快捷键及两处守卫的共同验证见 [GEOM-019](GEOM-019-undo-redo-shortcuts.md)。

`pnpm e2e:space-review` 与 `pnpm e2e:delete-modules` 在本机模拟 API 下通过。2026-12-07 复跑并补充模板弹层打开时 Ctrl+Z / Ctrl+Y 不操作底层空间的用例；设计画布拖动期间的守卫见 [GEOM-019](GEOM-019-undo-redo-shortcuts.md#2026-12-07-拖动对象期间禁用历史操作)。

## 2026-12-12 移除工装示例

空间核对侧栏移除工装示例入口及其上方的两条静态提示。图纸识别页移除「恢复演示示例」。两个入口共用的示例空间和底图一并删除。空楼层可上传图纸识别或手动画区。恢复已有本地草稿时，旧示例底图地址会被移除，已保存的空间及来源标记仍可读取。

前端生产构建与 `git diff --check` 通过。浏览器模拟 API 回归 `e2e:space-review`、`e2e:space-obstacles`、`e2e:layout-regions`、`e2e:drawing-entry`、`e2e:workflows` 和 `MOCK_API=1 e2e:smoke` 通过。布置区与图纸交接专项首轮遇到已过时的按钮标题和图纸标题定位，更新断言后通过。另用旧本地草稿验证空间多边形与来源标记仍可读取，且浏览器不再请求旧示例底图。真实识别服务联调未执行。
