# GEOM-021 空间边框/面积修改的内容拦截弹窗

日期：2026-12-16。状态：已实现，纯函数、前端构建与模拟 API 专项回归通过；真实后端联调与人工业务验收未执行。

## 目标

空间核对页中，修改数值宽深、拉伸/顶点/重描等边框编辑、旋转、合并/相减/柱形剔除以及尺寸校准会改变空间轮廓或面积。当受影响空间内已有结构类对象时，提交前弹窗拦截，按空间列出内容，由用户逐空间选择「撤销」或「清空」。

已确认口径：

- **撤销**：只撤销该空间本次操作，保持其原边框/面积及对象不变；多空间操作中其余空间继续执行。
- **清空**：接受该空间本次修改，并清空该空间全部结构类对象：家具（含商品引用）、该空间购物车行（含手动加购与共享行扣减/拆分/改挂）、六类建筑障碍（门洞/窗/禁放区/柱/井道/其他）、泡泡布置区、通道（含旧字段 `layoutPreferences.exclusions` 旧禁放区）、设施；保留批注、箭头、参考图、测距连线及其他布局偏好。仅有批注等非结构对象时不触发拦截。
- **纯平移不拦截**：空间整体拖动沿用 GEOM-007 的内容随动逻辑；拉伸、顶点编辑、重描、旋转等非平移变化才拦截。
- **多空间逐行独立**：柱形剔除、尺寸校准等同时影响多个空间的操作，弹窗列出所有受影响且有结构内容的空间，每行各自提供「撤销」「清空」，全部决定后一次性先应用几何，成功后再清空所选空间对象；取消整个弹窗则所有空间保持原状。

## 实现

- `frontend/app/utils/spatial/zoneContent.ts`：`structuralContentForZones` / `zoneStructuralContent` 统计家具、已选商品、六类障碍、泡泡区、通道、设施及自有/共享购物车行；`hasStructuralContent` 判定是否触发；`clearZoneStructuralPatch` 只清结构字段与 `channels`/`exclusions`，不改名称、用途、轮廓、测距与其他排版偏好。
- `frontend/app/utils/cartLineReduction.ts`：抽取共享购物车行拆分/改挂逻辑，新增 `planZoneContentClear(objects, cart, zoneIds, newLineId)`，移除目标空间家具、删除自有/手动行、按保留空间扣减或拆分共享行并重绑家具 `cartLineId`；不就地修改输入。
- `frontend/app/stores/office.ts`：
  - 新增 `clearZoneObjects(zoneIds)`，一次 `objectUpdate` 原子提交清空计划（一条撤销历史），清理目标空间的 placement/clipboard 临时状态并通过 `syncCartHistoryOnServer` 同步服务端选品变化；
  - `calibrateReviewPage(referenceDistance, lengthMm, excludedZoneIds)` 跳过被撤销空间，其他空间与图纸比例照常更新；
  - `cutColumnsFromZones(columns, excludedZoneIds)` 先按计划过滤撤销空间，再做单位一致性校验与提交。
- `frontend/app/components/OfficeCanvas/GeometryContentGuardDialog.vue`：`role="dialog" aria-modal="true"` 弹窗，展示标题/说明与逐空间内容明细、每行「撤销」「清空」按钮、已决定状态；多行需全部决定才提交；`Esc`、右上角关闭、遮罩与「取消本次操作」取消整个操作。样式在 `frontend/app/assets/css/space-review.css`，窄屏自动换行并支持列表滚动。
- `frontend/app/components/OfficeCanvas/SpaceReview.vue`：统一拦截助手 `requestGeometryGuard`，路由/楼层切换/卸载时取消等待；接入数值宽深（`applyLabelEdit`）、删除顶点（`deleteSelectedVertex`）、自由变换（`pointerUp`，先以 `detectTranslation` 放行纯平移）、旋转（`rotateSelectedSpace`，先做轮廓预校验）、沿墙重描（`applyTrace`）、合并与空间相减（`pickBooleanZone`）、柱形剔除（`applyColumnCutout`）、尺寸校准（`applyCalibration`）。取消弹窗保留未保存的尺寸编辑/轮廓编辑状态；几何操作失败时不清空对象。
- 既有 `frontend/scripts/e2e-space-cutouts-and-doors.mjs` 同步适配：剔除到有家具的空间时先完成拦截弹窗（选择清空），再断言 A 空间几何已裁剪、家具移除，邻室 B 与家具确认保持不变。

## 验证

均为模拟 API 前端验证，不包含真实后端、数据库、Java/CAD 或独立 lint/typecheck、统一 CI：

- `cd frontend && pnpm test:zone-content-clear`：通过（结构内容统计与不触发场景、清空补丁保留字段、单/多空间清空计划、共享购物车行拆分改挂与重绑、手动行删除、输入不变）。
- `cd frontend && pnpm test:zone-translation`：通过。
- `cd frontend && pnpm test:cart-line-reduction`：10 项通过。
- `cd frontend && pnpm build`：通过。
- `cd frontend && pnpm e2e:geometry-content-guard`：通过，覆盖：
  1. 数值改宽深弹窗明细（家具/商品/六类障碍/泡泡区/通道/设施/购物车）、弹窗前不提交、Esc 取消保留编辑、撤销保持原状且不增历史、清空应用新尺寸并只清结构对象（批注/箭头/参考图/测距/其他排版偏好保留，其他空间不变，共享购物车行扣减改挂与手动行删除）；
  2. 旋转与删除顶点拦截、撤销保留对象/轮廓、清空应用并清空；
  3. 柱形剔除跨共享墙列出两行，独立撤销 A/清空 B、全部决定前不提交，只裁剪并清空 B，A 轮廓与对象保留，购物车行对应清理；
  4. 底图重描轮廓撤销保留对象与轮廓、清空应用新轮廓并清空结构对象且保留批注/测距/其他空间；
  5. 尺寸校准列两个有内容空间，A 撤销保持原几何/对象/购物车，B 清空按校准比例缩放并清空结构对象，C 无内容自动校准。
- `cd frontend && pnpm e2e:zone-move`：通过（有内容空间纯平移不弹窗、内容随动及一次撤销恢复）。
- `cd frontend && pnpm e2e:space-cutouts-and-doors`：通过（已适配拦截弹窗与清空语义，含斜墙外开门保存与墙角换向失败反馈）。
- `cd frontend && pnpm e2e:space-review`、`pnpm e2e:space-obstacles`：在当前分支均于既有旧入口文案「进入家具排版 →」处超时（入口已改为「进入房间」，与本次改动无关）；`e2e:workflows` 同前分支基线旧文案问题未作为通过项。
- `git diff --check`：通过（仅 Windows 换行提示，无空白错误）。
