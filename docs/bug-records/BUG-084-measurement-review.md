# BUG-084 测距评审问题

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

## 2026-12-10 第三轮评审：六项修复

第 5 点 L 型桌内角命中问题按用户要求保持待定，本轮未修改。

### 现象与根因

1. 空间设计测距中按 Delete/Backspace 会删除房间：全局键盘入口仍进入普通删除分支，`deleteSpace` 也没有测距状态保护。
2. 从画布选区域 3 后再从列表选区域 1，拖动仍可能作用于旧区域；显隐开关还可能被旧拖动草稿覆盖：列表只写只读 computed，没有完整初始化选择状态，旧 `regionEditPreview` 继续参与渲染。
3. 旧布置区选中后 Shift 点设施，Delete 可能命中旧目标：设施加选没有清除异类选中状态。
4. 参考原图摆位与测距能同时开启：两个模式之间只有单向或没有互斥，指针处理和 Esc 顺序发生冲突。
5. 测距进入校准后取消，再做独立校准会自动回到测距：`measureResume` 在取消校准时未清理。
6. 两个闭合环面积重叠时 0 mm 标注可能出现在 `[0,0]` 等无关角点：`segmentDistance` 相交时直接返回 `p1`，它不是实际交点，也不保证位于重叠区域内。

### 修复

- 测距时在 `traceKey` 拦截 Delete/Backspace，并在 `deleteSpace` 做第二层状态保护。
- 画布与列表复用 `selectRegion`；列表只切换选中并清空旧草稿，实际顶点编辑再创建新草稿。
- Shift 点设施保留同类多选，清除其他类型选中及编辑草稿。
- 测距与参考原图摆位双向互斥。
- 校准应用或取消都消费一次性 `measureResume`，只有直接从测距进入并成功应用校准才恢复测距。
- 只在闭合环零距离时求真实面积交集，以最大交集区域质心作为标注点；不全局改变墙线、折线或正距离规则。

### 验证

新增断言在旧实现上分别复现了房间被删除、旧布置区继续编辑、参考面板不关闭和重叠标注点错误；修复后通过。最终执行：

- `pnpm build`
- `node scripts/test-object-measurements.mjs`
- `node scripts/test-review-measure.mjs`
- `node scripts/e2e-review-measure.mjs`
- `node scripts/e2e-measure-anything.mjs`
- `node scripts/e2e-space-review.mjs`
- `node scripts/e2e-channel-copy.mjs`
- `node scripts/e2e-layout-regions.mjs`
- `node scripts/e2e-reference-measure.mjs`
- `git diff --check`

全部通过。UI 验证使用模拟 API 与独立预览服务；未执行真实后端联调、触屏验收或 Java 全量测试。真实画布待用户实测，当前改动未提交。

## 2026-12-10 实测反馈：删除提示与参考家具保留

### 现象与根因

1. 测距中 Delete/Backspace 已阻止删除，但用户不知道操作为什么无效：键盘守卫只 `preventDefault` 后返回，没有调用反馈逻辑。
2. 参考原图摆位中识别出的家具，在点击测距后全部消失：这些线稿由临时 `referenceEditing` 驱动，上轮互斥实现直接把状态设为 `null`，右侧面板和画布层因此同时卸载。数据未被删除，但视觉反馈等同于消失。

### 修复

- 删除键拦截复用 `flagMeasureError`，在测距操作条给出 2.6 秒明确提示，保留输入框正常编辑行为。
- 开启测距时深拷贝并挂起参考编辑状态，面板关闭后仍用快照渲染只读家具；只读家具不响应拖动和 Delete，但加入测距目标，可直接点击量距。
- Esc 或再点测距退出后恢复原参考面板；测距中主动打开新的参考摆位时不恢复旧快照，避免覆盖新状态。

### 验证

新增断言先在旧实现失败：删除键后仍为普通 `hint`，测距后参考画布层等待超时。修复后通过构建、三项相关纯函数及 `e2e-review-measure`、`e2e-reference-measure`、`e2e-measure-anything`、`e2e-space-review`、`e2e-channel-copy`、`e2e-layout-regions`。其中参考专项实际添加一个参考家具，验证进入测距不消失、可测距、Delete 不删除及 Esc 恢复。

额外 `e2e-reference-layouts` 在早期“选择空间 测试会议室”按钮处超时，未进入本轮参考摆位路径，不记为通过。真实画布待用户复测；当前未提交、未推送。


## 2026-12-16 合并与斜转家具净距复验

合并 [PR #84](https://github.com/Chen-Minghuan/rsdp-office/pull/84) 时，将测距接入主线的统一工具栏，保留入房、方案、泡泡图快捷编辑与柱形剔除流程。参考家具仍可在测距期间作为只读端点。

PR 最新代码已经复用 `furnitureFootprintRings`，使用旋转和镜像后的占地轮廓。补充家具对家具的回归，用一个旋转 45° 的家具和一个位于其外接矩形角落的家具测距。实际轮廓相隔约 27.8 mm，界面显示 28 mm，连线长度与最近点一致，旋转画布视图后读数一致。纯函数同时覆盖真实接触与相交显示 0 mm。

生产构建、测距与排版纯函数通过。模拟 API 验证测距两页、参考草稿、通道复制、泡泡图、房间方案操作，以及柱形剔除和门洞。真实业务联调和人工验收未执行。
