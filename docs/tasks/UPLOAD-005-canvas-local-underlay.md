# UPLOAD-005 未识别上传图片的画布底图

## 目标

1. 上传楼层图片并完成空间识别：沿用原逻辑，使用识别方案底图与空间。
2. 上传楼层图片但未进行空间识别：画布正常显示，并将本地上传的楼层图片作为底图，可继续校准、画区等操作。
3. 未上传图片：画布正常使用，不显示底图。

## 实现

- `frontend/app/pages/canvas.vue`：当当前图纸未发起识别（`drawingNotYetRecognized`）、无匹配方案且类型为可显示图片时，从 IndexedDB（`loadFloorFile`）读取本地上传原图并生成临时 object URL 传给空间核对画布；卸载或切换时释放 URL。已识别/描摹方案和未上传图片不走该回退。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：新增 `localUnderlayUrl` 属性。回退底图存在时，底图地址优先使用本地上传图片，场景按本地图片固有宽高生成像素底图边界（不沿用不匹配的旧方案边界），画布适配和空白提示按实际底图判断；底图图片继续通过既有 SpatialCanvas 渲染，工具与画区逻辑不变。
- `frontend/scripts/e2e-canvas-entry-guard.mjs`：扩展回归覆盖未识别底图、原编辑保留、继续画区、无图片楼层无底图、全新楼层未识别底图与画区。

## 验证

执行环境：`frontend/`，模拟 API，Chromium headless。

- `pnpm build`：通过。
- `pnpm e2e:canvas-entry-guard`：通过。
  - 已有旧方案/旧空间的楼层上传 `1.png` 不识别后整页进入画布：`.space-review` 正常显示，本地上传图片以 `blob:` 地址渲染为 `865 × 481` 底图，不显示空白画布提示与识别拦截提示；旧空间与方案保留，仍可新建空间。
  - 全新楼层上传 `2.png` 不识别直接进入画布：显示本地上传底图，可手动画区并保留底图。
  - 未上传图片的楼层：画布正常显示空白手动画布，无底图图层。
  - 无效 `floorId` 仍跳回项目工作台且不渲染画布；其他有效楼层不串入上传楼层图纸与空间。
- `git diff --check`：通过。
- 未执行真实后端/PostgreSQL 联调与人工浏览器验收；底图回退依赖当前浏览器 IndexedDB 中保存的上传原图（其他设备未同步原图时无本地底图），PDF/CAD 未生成浏览器图片预览时不做该回退。
