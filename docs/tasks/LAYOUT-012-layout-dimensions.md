# LAYOUT-012 排版画布尺寸标注

状态：已编码待验证
更新日期：2026-12-14
负责人：Codex
关联：LAYOUT-001、LAYOUT-010、LAYOUT-011、GEOM-002

## 背景与目标

排版结果需要在单空间画布上直接表达实际毫米尺寸，帮助用户核对空间外接尺寸、模块规格、排布总长和排间净距。标注必须与当前空间和家具的世界坐标共用同一套变换，不能用屏幕像素估算。

## 实施范围

- 新增 `officeDimensionAnnotations` 尺寸计算模块：处理旋转家具的可见外包框、排版行分组、排间净距和毫米格式化。
- 单空间设计画布默认显示空间外接尺寸、每排总长、每个排版单元的实际宽×深；排间存在净距时显示垂直净距标注。
- 标注使用 SVG 世界坐标，与家具、空间、多边形、缩放和平移同步；标注层不拦截家具选择和拖动。
- 空间尺寸明确标为“外接尺寸”，避免把异形空间包围盒误认为净面积或精确墙边长度。

## 验收标准

- [x] 设计模式有尺寸标注层，且标注随画布缩放、平移和家具旋转保持对应。
- [x] 每个排版单元显示保存的实际宽×深毫米值。
- [x] 每排显示排版件数和总长；相邻排的非零间隙显示排间净距。
- [x] 异形空间使用外接尺寸措辞，不替代真实多边形边长或面积。
- [ ] 在浏览器回归中确认标注可见性、文本密度和拖动交互；当前环境缺少 Playwright 浏览器可执行文件。

## 实施与验证

- `frontend/app/utils/officeDimensionAnnotations.ts`
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`
- `pnpm build` 通过。
- `pnpm test:arrangement-presets` 通过。
- `git diff --check` 通过（保留既有换行符提示）。
- `pnpm e2e:meeting-layout` 未执行成功：环境缺少 Playwright Chromium，可安装浏览器后补跑。
- 修复开发模式运行时错误：尺寸标注间隙文字改为 `template v-for` 包裹 `text v-if`，避免 Vue 在循环前读取未定义的 `row`；清理旧开发进程后 `pnpm dev` 正常 READY，`/canvas` 与开发资源请求返回 200。

## 当前限制

标注目前覆盖空间外接框、排版行和家具模块尺寸；门洞、墙段逐边尺寸及椅子活动区标注仍属于后续几何/通行校验任务。字体大小按当前缩放动态调整，极端密集排版仍需浏览器视觉验收。

## 2026-12-03 外接长宽分边标注

外接框上边和左边分别绘制尺寸线。较长的一边标「外接长」，另一边标「外接宽」，单位为毫米。两条尺寸线随画布旋转，文字按读图方向翻转。工具栏「尺寸」按钮统一控制单空间画布的尺寸标注和图例，开启时高亮。测量继续沿用现有空间外接框和画布坐标。

选择操作说明移至工具栏「选择」旁的信息按钮。悬停、聚焦或点击可查看，按 Esc 可收起。放置指引、移动和旋转反馈按需显示在工具栏下方。提示浮层不参与布局，闲置时不预留空白，显示和收起时画布尺寸保持稳定。

- `pnpm build` 和 `git diff --check` 通过。
- `pnpm e2e:module-recommendations` 验证帮助入口、长宽分边、旋转与尺寸开关，以及 390px 下放置反馈出现时画布位置和尺寸保持稳定。`pnpm e2e:multi-furniture` 验证工具栏下方的旋转失败反馈及相关家具操作。两项通过。
- `pnpm e2e:product-scheme`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 通过。初次冒烟在浏览器后退回空间总览时超时，状态区改由页面直接渲染后重测通过。浏览器用例使用模拟 API，未执行真实后端联调。
- 移除空白行后，重新执行 `pnpm build`、`pnpm e2e:module-recommendations`、`pnpm e2e:multi-furniture` 和 `pnpm e2e:product-scheme`，均通过。390px 用例确认放置提示显示及收起时画布位置和尺寸一致。浏览器继续使用模拟 API。
- 尺寸开关合并后，`pnpm build`、`pnpm test:layout-references`、`pnpm e2e:module-recommendations`、`pnpm e2e:space-obstacles` 和 `pnpm e2e:product-scheme` 通过。独立的 `pnpm e2e:layout-references` 在空间核对阶段等待测试会议室超时，未进入排版。浏览器用例使用模拟 API。

## 2026-12-03 图层与对照移至工具栏

顶部「图层」菜单默认收起，集中控制原始图纸、底图透明度、设计空间轮廓和原始识别轮廓。单空间画布使用菜单设置渲染相应图层，展开、关闭菜单时画布位置和尺寸保持稳定。

- `pnpm build`、`pnpm e2e:space-obstacles`、`pnpm e2e:product-scheme`、`pnpm e2e:floor-references` 和 `git diff --check` 通过。浏览器使用模拟 API。建筑标注专项覆盖 390px 菜单、四项设置、Esc、重开后保留透明度及菜单与尺寸按钮的独立操作。
- `pnpm e2e:layout-planning` 的底图透明度键盘调整和返回重进恢复默认值断言通过，后续在既有的撤销关联选品断言失败。见 [LAYOUT-047](LAYOUT-047-meeting-furniture-reference.md)。

## 2026-12-04 尺寸弹窗 Enter 应用

单件和批量尺寸弹窗的宽度、深度输入框支持按 Enter 应用，行为与点击「应用尺寸」一致。校验失败时保留弹窗和原几何；尺寸未变化时只提示，不写回；成功修改仍沿用现有排版确认失效和一次撤销链路。旋转角度输入、原位换图例及按钮等交互不触发尺寸应用；Shift/Ctrl 组合键、输入法组字和重复按键不提交尺寸。监听随组件卸载清理。

- `frontend/scripts/e2e-single-space.mjs` 补充 Enter 越界失败、原几何保留、Shift/Ctrl、IME、重复按键、成功应用及无变化不写回断言。
- `frontend/scripts/e2e-multi-furniture.mjs` 补充批量 Enter 应用、未修改轴保留、一次撤销，以及旋转 Enter 不修改尺寸、不关闭弹窗断言。
- 2026-12-04 实际执行：`pnpm build`、`pnpm e2e:single-space`、`pnpm e2e:multi-furniture`、`pnpm e2e:module-recommendations`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 均通过。构建保留既有重复导入和大 chunk 警告。
- 本机 Playwright 默认 Chromium 可执行文件缺失，浏览器回归通过 `PLAYWRIGHT_EXECUTABLE_PATH` 使用已安装 Chrome 实际执行；工作流与冒烟使用现有 3001 前端服务，其余专项自动启动独立生产预览。浏览器用例均拦截或模拟 API，不代表真实后端联调或业务验收。
- 本次无 Java/CAD 改动，未运行对应测试；未配置独立 lint/typecheck，不声称已执行。
## 2026-12-03 选择按钮悬停提示

移除「选择」旁的独立信息按钮。悬停或键盘聚焦「选择」时显示原有操作说明，移开或失焦后隐藏，键盘聚焦时可按 Esc 收起。单击「选择」切换工具，提示浮层不占用画布空间。

`pnpm build`、`pnpm e2e:module-recommendations` 和 `pnpm e2e:product-scheme` 通过。浏览器使用模拟 API，确认悬停提示、键盘收起、工具切换及画布位置和尺寸稳定。

本机前端 `3001` 已重启，`/canvas` 和新版静态资源均返回 HTTP 200。

## 2026-12-04 图层按钮移至适屏右侧

产品选型工具栏的「图层」按钮紧邻「适屏」右侧，菜单向左展开。前端构建和建筑标注模拟回归通过，覆盖桌面和 390px 视口的按钮顺序、同行布局和菜单可达性。

## 2026-12-03 本机重建与运行交接

按当前工作区重建前后端，保留既有未提交修改。前端执行 `corepack pnpm build`（当前 shell 没有独立 pnpm 可执行文件）；Java 使用 JDK 21 执行 `mvn -f backend/pom.xml -DskipTests package`，均通过。本轮未重复开发 agent 已完成的两项模拟 UI 回归，也未重新运行 Java 测试。

- 独立运行目录：`output/local-runtime/restart-check-20261203.4vOWnPVu`；Java PID `80614`、前端 PID `80615`。
- `http://127.0.0.1:3001/canvas` HTTP 200，入口脚本 HTTP 200 且 SHA256 与本次构建文件一致；`http://127.0.0.1:8082/actuator/health` HTTP 200、`{"status":"UP"}`；8082 `/api/auth/me` 匿名请求 401。当前前端本机配置直接访问 `http://localhost:8082`，3001 不提供生产态 API 代理。
- 重启前 JVM 类直方图中没有 `WorkbookPreviewCache$Session` 活实例，HTTP 工作线程空闲、没有执行中的工作簿/材质识别栈。未刷新或关闭用户浏览器、未代用户导入商品；页面草稿状态因界面访问未获授权而未核验。
- 后端日志：`output/local-runtime/restart-check-20261203.4vOWnPVu/backend.log`。它与原 `output/local-runtime/restart-20261203.JUbY2xH6/backend.log` 是同一 inode 的硬链接；新进程追加输出，历史记录保留，既有按原文件跟随的命令可继续读取。构建日志、PID 和健康检查结果在新运行目录内。
- 右侧「后端运行日志 · 8082」终端显示未完成核验：界面工具未获授权访问 Orca/Otty，进程检查也未发现活动的 tail 日志跟随进程。本轮没有声称已恢复该终端显示；可在该终端执行 `tail -n 80 -F /Users/rooom01/work/rsdp-office/output/local-runtime/restart-check-20261203.4vOWnPVu/backend.log`。

以上为本机运行检查，不扩大为真实业务验收或远程部署。

## 2026-12-04 图层位置调整本机运行更新

当前工作区前端 `corepack pnpm build`、Java JDK 21 `mvn -f backend/pom.xml -DskipTests package` 均成功；按用户追加要求沿用该批产物，未再次构建、未打开终端。独立 JAR 与前端 .output 校验通过后，仅停止原 3001/8082 服务。

- 前端 3001 PID `79273`，Java 8082 PID `79272`。运行目录 `output/local-runtime/layer-menu-20261204.nHDgTv5U`。
- `/canvas` HTTP 200；入口及包含本轮画布工具栏的 11 项 JS/CSS HTTP 200，SHA256 与运行副本一致。8082 `/actuator/health` HTTP 200、`{"status":"UP"}`。
- 后端实际日志 `/Users/rooom01/work/rsdp-office/output/local-runtime/layer-menu-20261204.nHDgTv5U/backend.log`，新进程 stdout/stderr 均指向该文件；旧运行日志保留。日志窗由用户接入，本轮未操作 Orca。前端日志、构建日志、PID 与健康结果在同一目录。
- 重启前没有活跃 Excel 预览 Session 或正在执行的工作簿/材质识别请求；未操作用户浏览器或提交商品。记录前核对原有 1112 项仓库文件哈希一致，保留既有未提交代码；其他原有监听进程仍在运行。
- 启动日志无 ERROR；后台请求出现一项「当前楼层不存在该空间」业务 WARN，健康检查仍为 UP。本轮未修改该业务逻辑。

本轮仅完成构建与本机运行检查，未重复开发交接已通过的建筑标注模拟回归或 Java 测试，不扩大业务验收。

## 2026-12-07 PR #61 合并复核

- 将 [PR #61](https://github.com/Chen-Minghuan/rsdp-office/pull/61) 的 `c301e3f6` 与主分支 `4051098a` 整合，仅 `docs/status.md` 发生冲突，双方进度记录均保留，功能代码无需改动。
- 在独立检出上实际执行 `corepack pnpm build`、`corepack pnpm e2e:single-space`、`corepack pnpm e2e:multi-furniture`，均通过；浏览器使用 `PLAYWRIGHT_EXECUTABLE_PATH` 指定本机 Chrome，全部 API 模拟。
- 文档相对链接及 `git diff --check` 通过。未重复运行全工作流、真实后端联调、Java 或 CAD 测试；未执行部署或本机服务重启。

## 2026-12-07 点击画布关闭工具栏弹层

设计画布的「建筑标注」「布置区」「设施标注」弹层在点击画布后保持打开，挡住后续绘制和选择。现在这三类弹层在工具栏外按下指针时关闭；点击弹层内部或工具栏按钮本身不关闭。画布 `pointerdown` 使用 `stopPropagation`，监听改在 document 捕获阶段，避免收不到事件。通道弹层与楼层参考图弹层保留各自交互，不随画布点击关闭。

- `frontend/app/components/OfficeCanvas/CanvasToolbar.vue`：新增 `canvasDismissedPopovers` 白名单与 document 捕获阶段 `pointerdown` 监听，组件卸载时移除；无当前空间时 `zoneBounds` 补齐 `maxX/maxY` 兜底。
- `frontend/scripts/e2e-layout-regions.mjs`：新增三类弹层「打开 → 弹层内点击保持 → 点击画布关闭」断言，以及通道弹层不随画布点击关闭的对照；同时修正因撤销按钮 `title` 改为「Ctrl+Z 撤销」而失效的旧选择器，改为按角色和名称定位。
- 验证：`pnpm build`、`pnpm e2e:layout-regions`、`pnpm e2e:space-obstacles` 通过，全部 API 模拟。`pnpm e2e:channel-copy` 在后续「Ctrl+左键点击通道条带」步骤超时；还原本轮工具栏改动后在同一环境复现，属既有问题，不计入本轮通过。未执行真实后端联调、部署或 Java/CAD 测试。

## 2026-12-14 PR #99 合并修复

- 画布容器隔离布局和绘制，取消世界画板的强制合成层。尺寸、建筑与设施文字、泡泡图与通道文字、家具选品角标使用视口像素绘制，锚点通过与指针逆变换配对的相机投影定位。平移由各覆盖层整体应用。
- 低倍率保留外接长宽、离墙距离和选中家具宽深，暂隐密集的组间净距文字。贴墙 `0 mm` 保留 6 px 刻度。已选品勾、组号、密集角标边框和只读保护沿用主分支行为。
- 滚轮按事件顺序限制在适屏倍率的 10%–500%，每帧应用一次。底图禁止原生拖动，框选屏蔽浏览器文字选择，浮动编辑卡仍可选择文字和输入。
- 在合入 PR #91 的主线基础上完成隔离构建，`pnpm build`、`pnpm test:furniture-footprint` 和 `git diff --check` 通过。Chrome 模拟 API 回归通过 `e2e:canvas-dimensions`、`e2e:furniture-selection-badges`、`e2e:multi-furniture`、`e2e:space-obstacles`、`e2e:layout-regions`、`e2e:project-permissions`、`e2e:preview-drag`、`e2e:recognition-paste`、`e2e:channel-copy`、`e2e:workflows` 和 `MOCK_API=1 pnpm e2e:smoke`。
- 真实图纸在原故障浏览器和显卡环境中的白块与工具栏回归待复验。未执行真实后端联调、Java/CAD 测试或部署。
