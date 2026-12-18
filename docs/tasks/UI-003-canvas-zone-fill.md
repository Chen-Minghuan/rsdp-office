# UI-003 设计画布背景与空间内部填充

状态：已通过新增模拟回归与生产构建，完整单空间回归脚本在既有刷新断言失败，待人工视觉验收
更新日期：2026-12-18
负责人：张伟旭
基线/交付版本：`2538883f`（合入分支 `zwx/feat-Batch-Rename`）；本轮补测与文档在工作区，未提交
关联：[GEOM-005 单空间视图隔离](GEOM-005-single-space-view.md)、[UI-002 空间核对与设计侧栏拖宽](UI-002-canvas-panel-resize.md)

## 目标与验收

触发：进入单空间设计画布（`/canvas?mode=design&zoneId=<空间ID>`）查看当前房间与底图。

结果：画布背景为深灰色，空间内部用独立浅灰填充层显示真实轮廓，轮廓层只保留描边，不明显压暗户型底图，也不拦截指针。

- [x] 设计画布背景为 `#7B8088`（`rgb(123, 128, 136)`）。验证：`pnpm e2e:canvas-zone-fill`。
- [x] 独立 SVG 图层 `data-testid="design-zone-fill"` 以 `#E0E1E3` 填充空间真实多边形轮廓，位于底图与轮廓层之前。验证：`pnpm e2e:canvas-zone-fill`。
- [x] 填充层 `pointer-events: none`，空间中心命中的不是填充层。验证：`pnpm e2e:canvas-zone-fill`。
- [x] 轮廓层多边形 `fill` 为 `transparent`，只保留描边，避免重复叠加填充。验证：`pnpm e2e:canvas-zone-fill`。
- [x] 不改变坐标变换、空间几何、家具、排版和空间核对画布数据。验证：e2e 断言填充点与空间多边形一致，`pnpm e2e:delete-modules` 回归通过。

范围：仅 `CanvasBoard.vue` 单空间设计画布的背景色、区域填充与轮廓填充；空间核对 `SpatialCanvas` 与项目总览不变，无接口或数据库变更。

## 现状与依赖

- 提交 `2538883f` 将画布背景从浅米色 `#faf9f7` 改为深灰 `#7B8088`，在户型底图之前新增 `design-zone-fill` 图层并统一使用空间多边形，将原轮廓 `fill="#79ac94"` 改为 `transparent`。
- 该提交没有对应任务记录或测试；设计画布现有模拟回归脚本 `e2e:delete-modules` 持续通过，可作为交互回归。

## 实施步骤

- [x] 核对填充层与轮廓层使用同一真实多边形，且位于底图/轮廓之前。
- [x] 新增 `e2e-canvas-zone-fill.mjs` 与 `e2e:canvas-zone-fill` 命令。
- [x] 运行生产构建与相关模拟回归，更新本任务记录、`docs/status.md` 与 `docs/README.md`。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-17 | 提交 `2538883f` 调整设计画布背景与区域填充 | `CanvasBoard.vue` 改动 | 需要补测试与文档 |
| 2026-12-18 | 以模拟 UI 断言覆盖视觉契约与指针穿透 | 现有脚本未覆盖该外观；新增独立 e2e | 真实视觉观感仍待人工验收 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | 工作区（基线 `7104c223`），Node v24.20.0 / pnpm 12.11.2 | `pnpm build` | 通过：Nuxt/Nitro 生产构建完成 | 不代表独立 lint/typecheck |
| 2026-12-18 | 同上，mock API + 独立生产预览 | `pnpm e2e:canvas-zone-fill` | 通过：深灰背景、浅灰填充层、真实轮廓、仅描边轮廓、图层顺序与指针穿透 | 真实后端、真实底图观感与人工视觉验收未执行 |
| 2026-12-18 | 同上 | `pnpm e2e:delete-modules` | 通过：单空间设计画布交互回归 | mock API |
| 2026-12-18 | 同上 | `pnpm e2e:room-editing` | 失败：等待「当前空间待复核确认」提示超时（脚本第 132 行）；`docs/status.md` 2026-12-17 已记录该断言在主线同处超时，本次不计为通过 | 未修复既有超时 |
| 2026-12-18 | 同上 | `pnpm e2e:single-space` | 失败：刷新后设计空间切换器可见性断言（脚本第 144 行）未通过，未继续后续断言 | 未确认是否与本次外观改动相关，不计为通过 |

## 交付与下一步

- 变更：`frontend/scripts/e2e-canvas-zone-fill.mjs`（新增）、`frontend/package.json`、`docs/tasks/UI-003-canvas-zone-fill.md`、`docs/status.md`、`docs/README.md`。
- 下一步：人工在真实项目底图上确认深灰背景与浅灰填充的对比度和可读性；若需调整颜色，仅修改 `CanvasBoard.vue` 并同步更新 `e2e:canvas-zone-fill` 断言。完整单空间回归脚本的刷新断言失败需另行排查。
