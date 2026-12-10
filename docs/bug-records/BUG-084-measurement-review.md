# BUG-084 测距二次评审三项问题

日期：2026-12-10
关联：Chen-Minghuan/rsdp-office PR #84 / LAYOUT-052
状态：已修复并通过模拟回归，待真实画布人工验收

## 现象

1. 1000 × 1000 mm 家具旋转 45° 后，到底图点的实际净距约 349 mm，界面却显示 0 mm；折线完全位于家具占地内时反而显示非零距离。
2. 在空间一点击测距起点后切到空间二，旧起点仍保留，第二次点击会生成跨房间读数。
3. 连续复制通道后按 Esc，通道已保留但左下角详情卡不恢复，需要再次点击。

## 根因

- `collectMeasureTargets` 使用 `furnitureFootprintRects`，其几何是旋转后的外接矩形，不是实际旋转轮廓。
- 环↔折线只计算线段距离，没有折线完全位于闭合环内的包含判断。
- 测距状态只在工具开关变化时清理，没有监听 `designZoneId`。
- 退出通道放置恢复了 `selectedChannelIds`，但详情卡的另一显示条件 `channelEditorActive` 未恢复。

## 修复

- 测距目标改用已有 `furnitureFootprintRings`。
- 新增 `ringPolylineDistance`：边线不相交且折线顶点全部在环内时返回 0，标注两端重合。
- `designZoneId` 变化时清理待定端点、悬停预览与正式读数，派生高亮随之清除；测距工具保持激活。
- 退出通道放置时同时恢复选中 ID 和详情卡激活状态，优先回选最后放置通道。

## 验证

新增几何单测与双房间、最后通道详情浏览器断言先在旧实现上失败，修复后通过。最终通过：

- `pnpm build`
- `node scripts/test-object-measurements.mjs`
- `node scripts/test-review-measure.mjs`
- `node scripts/e2e-measure-anything.mjs`
- `node scripts/e2e-channel-copy.mjs`
- `node scripts/e2e-review-measure.mjs`
- `node scripts/e2e-space-review.mjs`
- `git diff --check`

浏览器用例使用模拟 API 和独立预览服务。未执行真实后端联调、触屏验收或 Java 全量测试；本次没有 Java 改动。
