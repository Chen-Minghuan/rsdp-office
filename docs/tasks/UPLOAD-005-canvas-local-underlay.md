# UPLOAD-005 未识别上传图片的画布底图

状态：已实现，待人工业务验收
更新日期：2026-12-18
负责人：张伟旭
基线/交付版本：分支 `zwx/feat-Create-Strategy`（合并基线 `abe138f9`，合并提交 `379b1ec4`）；本轮测试补全为未提交工作区改动
关联：[UPLOAD-004](UPLOAD-004-canvas-entry-guard.md)、[UPLOAD-006](UPLOAD-006-project-create-overview-and-retire-drawing-page.md)、[架构](../architecture.md)

## 目标与验收

触发：楼层上传图纸后未进行空间识别，进入 `/canvas`。

结果：画布正常显示并将本地上传的楼层图片作为底图，可继续校准、画区等操作；已识别沿用方案底图；未上传图片不显示底图。

范围：仅前端画布底图回退与本地 IndexedDB 原图读取，不改识别后端与空间存储格式。

- [x] 上传图片但未识别时，画布读取 IndexedDB 原图并以 `blob:` 地址作为底图，按图片固有宽高生成像素底图边界。验证：`pnpm e2e:canvas-entry-guard`。
- [x] 底图存在时可继续新建空间，原空间与图纸方案保留，不显示空白手动画布提示。验证：`pnpm e2e:canvas-entry-guard`。
- [x] 已识别/描摹方案与未上传图片的楼层不走本地底图回退。验证：`pnpm e2e:canvas-entry-guard`。

## 现状与依赖

- 本地原图保存于 IndexedDB `floorFiles`，由 `loadFloorFile` 按存储账号、楼层与上传标识读取。
- 仅图片类型可回退；PDF/CAD 未生成浏览器图片预览时不做该回退。

## 实施步骤

- [x] `frontend/app/pages/canvas.vue`：当前图纸未发起识别（`drawingNotYetRecognized`）、无匹配方案且类型为图片时，从 IndexedDB 读取本地上传原图生成临时 object URL 传给空间核对画布；卸载或切换时释放。
- [x] `frontend/app/components/OfficeCanvas/SpaceReview.vue`：新增 `localUnderlayUrl` 属性；回退底图存在时优先使用本地上传图片，场景按图片固有宽高生成像素底图边界，画布适配与空白提示按实际底图判断；工具与画区逻辑不变。
- [x] `frontend/scripts/e2e-canvas-entry-guard.mjs`：覆盖未识别底图、原编辑保留、继续画区、无图片楼层无底图、全新楼层未识别底图与画区；同步合并主线后的「新建房间」形状弹层选择。

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-18 | 未识别图片用本地原图作底图，不沿用不匹配旧方案边界 | 旧方案边界与新图比例无关，会造成画布适配与画区坐标错误 | 校准前按像素边界，校准后统一毫米 |
| 2026-12-18 | 回退依赖 IndexedDB 原图 | 原图仅存当前浏览器，跨设备不同步 | 其他设备无本地底图但不阻断画布 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-18 | `frontend/`，Node v24.20.0 / pnpm 12.11.2 | `pnpm build` | 通过 | 不代表 lint/typecheck |
| 2026-12-18 | 模拟 API，Chromium headless | `pnpm e2e:canvas-entry-guard` | 通过：已有旧方案/旧空间楼层上传 `1.png` 不识别后整页进入画布，`.space-review` 正常显示，底图 `865 × 481` `blob:` 地址，旧空间与方案保留并可继续新建空间；全新楼层上传 `2.png` 显示底图并可画区；未上传图片楼层无底图图层；无效 `floorId` 跳回且不渲染画布 | 真实后端/PostgreSQL、真实图纸与人工验收未执行 |
| 2026-12-18 | 工作区 | `git diff --check` | 通过 | — |

## 交付与下一步

- 变更：`frontend/app/pages/canvas.vue`、`frontend/app/components/OfficeCanvas/SpaceReview.vue`、`frontend/scripts/e2e-canvas-entry-guard.mjs`、相关文档。
- 剩余限制：本地底图比例校准依赖用户手工两点校准，未发明真实/演示以外的自动比例识别；PDF/CAD、其他设备无 IndexedDB 原图时不显示本地底图。
