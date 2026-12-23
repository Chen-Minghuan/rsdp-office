# GEOM-023 空间旋转手柄与轮廓编辑条收口

## 目标

- 删除空间编辑页导航栏下方的紫色轮廓编辑条（`.contour-edit-bar`，含「锁定比例」勾选与数值旋转表单），交互对齐飞书图形。
- 空间旋转改为画布手柄拖拽：选中空间后右下角常显双向弧形箭头手柄，四角提供旋转热区（hover 显示箭头）；拖拽绕**包围盒中心**旋转，默认自由角度、按住 Shift 按 15° 步进；仅选中后显示手柄。
- 锁定比例不再提供勾选框，角点等比缩放只认 Shift。

## 改动

- `frontend/app/utils/spatial/geometry.ts`：新增 `rotateRingAround(ring, center, angleDeg)` 与 `ringBoundsCenter(ring)`；`rotateRing` 增加可选 `center` 参数，缺省仍绕面积质心（旧行为不变）。
- `frontend/app/stores/office.ts`：`rotateZone(id, angleDeg, clearIds, center?)` 增加可选旋转中心；轮廓、建筑约束、泡泡图、设施共用同一中心，缺省保持各自质心。
- `frontend/app/components/OfficeCanvas/SpatialCanvas.vue`：新增 `rotateStart` 事件与 `canRotate` 属性（默认 `true`）；选择模式单选且允许旋转时渲染右下角常驻手柄与四角旋转热区（`data-rotate-handle` 挂在角点分组上，`data-testid="rotate-handle-{nw,ne,se,sw}"` 留在角点热区，可见双向弧形箭头图标自身也覆盖透明圆形热区，确保直接拖角点或拖图标均可触发并保持 hover 态）；`onPointerDown` 优先拦截旋转手柄，避免落入整间移动或框选。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：删除紫色 `.contour-edit-bar` 及 `keepAspect`/`rotateAngle`/`rotateDirty`/`rotatePreviewRing`/`discardRotatePreview`/`applyRotate`/`rotate90` 等旧表单逻辑；新增 `startRotate`（拦截只读/锁定/忙碌/守卫/校准/测距/描摹/画区状态），`drag` 增加 `rotation` 分支，`pointerMove` 实时预览、`pointerUp` 调 `rotateSelectedSpace(angle, center)` 落库（前置检查 `zone.locked`）；`Esc` 取消旋转时清空 `rotatePointer` 并提示「已取消本次旋转」；向 `SpatialCanvas` 传入 `:can-rotate` 隐藏只读/锁定/忙碌态手柄；新增跟随指针的角度气泡（`rotate-drag-hint`）；`transformContour` 等比缩放改用 `shiftPressed`。
- 测试：`frontend/scripts/e2e-space-review.mjs` 旋转段重写为手柄拖拽（预览不落库、180° 逐顶点、Esc 取消、Shift 步进、撤销），锁定比例勾选改为 Shift；`frontend/scripts/e2e-geometry-content-guard.mjs` 新增 `dragRotate90`（等待两帧布局稳定），两处 `rotate-90` 点击改为拖拽；`frontend/scripts/e2e-smoke.mjs` 中已移除的 `.contour-edit-bar` 改为 `enter-room` 按钮作为画布外目标。

## 交互约定

- 旋转中心为包围盒中心（飞书口径），存储环 Y 向下时正角即屏幕顺时针。
- 拖拽过程只写 `drag` 预览，松手才经 `rotateSelectedSpace` 落库并走几何守卫；Esc 取消本次拖拽不应用；撤销粒度为一次拖拽。
- 多选、编辑轮廓模式、未校准源坐标、拖拽中不显示旋转手柄。

## 验证

- `corepack pnpm build`（基于合入最新 `origin/main` 后代码）通过。
- 纯函数：`test-layout-facilities.mjs`（10 组）、`test-auto-layout.mjs` 通过。
- `e2e-geometry-content-guard.mjs`：两处拖拽 90° 旋转、几何守卫撤销/清空、宽深互换均通过（额外核对可见图标中心 `elementFromPoint` 命中旋转手柄）；脚本停在后续校准场景第 633 行 `clearZone('G-B')` 等待响应超时。
- `e2e-smoke.mjs`：已将失效的 `.contour-edit-bar` 引用替换为 `enter-room`；运行在更前面的第 103 行（选择工具快捷键提示文案断言与当前主线文案不一致）即提前失败，未到达画布外右键与拖拽段。
- 截图验证：选中态右下角双向弧形箭头手柄正常显示、紫色条已移除；拖拽中实时旋转预览、原轮廓虚线参考与跟随指针角度气泡均正常。

## 既有问题（与本次改动无关）

- `e2e-geometry-content-guard.mjs` 后续校准场景（合入最新 `origin/main` 后第 633 行 `clearZone('G-B')` 超时；此前基线为校准比例断言失败）：与旋转改动无关，本次未触碰校准逻辑。
- `e2e-smoke.mjs` 第 103 行选择工具提示文案与当前主线文案不一致，提前失败。
- `e2e-space-review.mjs` 第 798–885 行变换段仍引用当前代码中已不存在的 `[data-resize-handle]`（`assert.equal(count, 8)` 前置失败），该段在改动前即无法运行，其后的旋转段因此无法通过整文件运行到达；旋转段已按新手柄交互重写，但未能在整文件流程中执行验证。

## 未执行

真实后端联调、Java/CAD 测试、独立 lint/typecheck、统一 CI、`e2e:workflows` 全量与人工业务验收。

## PR #133 合并评审修复

- 旋转预览和提交使用按下手柄时的空间 ID 和旋转中心。拖动中切换选中空间或切换画布上下文会取消预览。
- 旋转复用轮廓编辑的 3 个屏幕像素阈值。松手距起点不足阈值时恢复原轮廓，画布修订和撤销记录不变。
- 在「编辑轮廓」中按住 Shift 拖角启动等比缩放。矩形固定对角，任意多边形沿用包围盒中心，拖动中松开 Shift 保留本次缩放手势。角点提示和按键高亮与操作一致。

前端构建、布局设施、自动布局和泡泡图轮廓纯函数测试通过。模拟浏览器通过 `e2e:space-rotate-handle`、`e2e:workflows`、`e2e:zone-move` 和 `e2e:annotation-polygon`。定向用例覆盖 Tab 切换房间取消旋转、1 像素不提交、90° 有效旋转和 Shift 等比缩放。

`e2e:geometry-content-guard` 通过前段旋转保护验证，后段等待校准事务响应超时。`e2e:space-review` 停在预期旧用途颜色的断言，模拟冒烟停在旧快捷键提示的文案断言。未进行真实后端联调、Java/CAD 测试或人工业务验收。
