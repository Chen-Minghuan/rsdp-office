# GEOM-024 尺寸校准的底图归属

状态：已合入本地集成分支。前端构建、校准纯函数和几何内容守卫模拟回归通过。

更新日期：2026-12-28

交付版本：PR #128 的 `a4e598ac`

关联：[GEOM-021](GEOM-021-space-geometry-content-guard.md)、[RECOG-003](RECOG-003-dimension-calibration.md)、[UPLOAD-006](UPLOAD-006-project-create-overview-and-retire-drawing-page.md)

## 目标与验收

场景：楼层原有 `4000 × 3000 mm` 房间且 `mmPerSourceUnit = 1`，更换未识别底图后，以同一端点连续两次输入 `2000 mm`，原房间不得被错误并入新底图比例。

- [x] 空间保存稳定 `calibrationDrawingId`，仅当前底图校准组参与首次换算和再次换算。
- [x] 更换底图不迁移旧空间归属；未知来源的旧毫米空间按独立几何保留。
- [x] 当前底图空间只在实际比例变化时缩放，同比例重复应用保持几何与确认状态。
- [x] 识别、当前底图手画、拆分继承当前归属；合并/剔除仅在同属一张底图时继承，混合来源不继承。
- [x] 内容保护只列出本次会实际改变几何的当前底图空间。
- [ ] 真实后端、PostgreSQL、Java/CAD 和人工业务验收。

## 实现

- `frontend/app/types/office.ts`：`ZoneObject` 增加可选 `calibrationDrawingId`，随画布 JSON 透传，无接口或数据库表变更。
- `frontend/app/utils/spatial/review.ts`：集中实现当前底图 ID、空间有效归属、旧数据保守回退及 `zoneCalibrationScale(..., followsCurrentDrawing)`；返回 `geometryChanged` 区分真实几何变化与仅补归属。
- `frontend/app/stores/office.ts`：识别与手画记录当前底图；合并、拆分、剔除按共同归属继承；校准只改当前底图目标，同比例时不失效确认，纯归属回填也不会误触发几何失效。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：内容保护按同一目标判定，只提示本次将改几何且含结构内容的当前底图空间；文案明确其他底图或未关联空间保持原尺寸。
- `frontend/app/components/OfficeCanvas/CanvasBoard.vue`：兼容画布手动新建空间同样记录当前底图 ID。
- 测试扩展 `frontend/scripts/test-layout-planning.mjs` 与 `frontend/scripts/e2e-geometry-content-guard.mjs`。

## 验证记录

| 日期 | 环境/样本 | 命令或操作 | 结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-23 | 当前工作区，纯逻辑 | `pnpm test:layout-planning` | 通过；覆盖旧房间独立、同底图同比例幂等、实际比例换算、旧数据回退与模板隔离 | 真实样本 |
| 2026-12-23 | 当前工作区，前端生产构建 | `pnpm build` | 通过 | 真实后端联调 |
| 2026-12-23 | Chromium，模拟 API | `pnpm e2e:geometry-content-guard` | 通过；新增 5c 连续两次校准原房间保持 `4000 × 3000`，新画带家具空间从比例 2 调到 4 时仅该空间触发保护并缩放 | 真实上传接口与数据库 |
| 2026-12-23 | Chromium，模拟 API | `pnpm e2e:workflows` | 通过 | 真实后端联调与人工验收 |
| 2026-12-23 | 当前工作区，纯逻辑 | `pnpm test:split-reassign` | 通过 | 真实拆分数据 |
| 2026-12-23 | Chromium，模拟 API | `pnpm e2e:review-measure` | 未到达校准步骤，在未校准提示条 `data-state` 基线断言失败（脚本第 94 行） | 校准后测距 |
| 2026-12-23 | Chromium，模拟 API | `pnpm e2e:space-review` | 在待复核颜色断言失败（脚本第 227 行），与校准改动无关 | 整文件回归 |

## 交付与下一步

- 自动化已验证用户给出的重复校准路径，不将模拟 API 结果视为真实后端或人工验收。
- 旧数据只有来源分析与当前底图明确匹配时才回退归属；无法确认的旧毫米空间保持独立，避免静默变形。
- 待真实前后端联调后检查画布保存/读取透传及人工业务验收。
