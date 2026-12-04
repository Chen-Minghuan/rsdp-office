# LAYOUT-012 排版画布尺寸标注

状态：已编码待验证
更新日期：2026-12-04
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
