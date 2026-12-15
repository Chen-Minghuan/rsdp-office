# LAYOUT-052 家具复制多方向落位

状态：已编码，专项自动化验证通过，待真实业务页面人工验收
更新日期：2026-12-10
负责人：hxy（AI 会话）
基线/交付版本：工作区（分支 `hxy/layout-furniture-copy-mirror`，从已同步 `upstream/main` 的 `dev/hxy` 切出），未提交
关联：[LAYOUT-053](LAYOUT-053-furniture-batch-copy-paste-mirror.md)、`frontend/app/stores/office.ts`、`frontend/app/utils/officeManualPlacement.ts`

## 背景与根因

空间设计中「修改尺寸」对话框的「单个复制」（原「复制」）按钮在某些位置必然失败：对话框提示「此位置超出空间边界」，但原模块本身并未越界。

根因是原 `duplicateFurniture` 把副本落位写死为固定偏移 `x + 200, y + 200`，随后只调用一次 `officeFurnitureMoveProblem` 做硬校验，失败即拒绝，不做换方向重试。原模块右侧或下侧离边界不足时，副本必然越界；报错描述的是副本位置，不是原模块位置。

同时发现一个校验盲区：原调用为 `officeFurnitureMoveProblem(zone, [...current, copy], current)`，`existing=current` 经 movingIds 过滤后 `others` 为空，副本不会检查与既有家具的重叠。

## 目标与验收

触发：在空间设计中选中家具模块，点「单个复制」。
结果：副本优先落在原模块右下 200mm；该位置不可用时自动尝试其他方向；全部方向不可用时给出明确错误，且不写入半成品。

- [x] 原模块贴右/下边界时，自动化用例验证副本可落到其他可用方向。
- [x] 默认位置与其他家具重叠时自动换方向，不再静默重叠。
- [x] 候选位置全部不可用时返回明确兜底文案，不新增家具。
- [x] 小尺寸模块仍优先落右下 200mm；家具较宽/较深时按实际占地避让原模块。
- [ ] 用户在真实业务页面复测原贴边界场景。

## 实际实现

### 1. 共享候选偏移表

LAYOUT-053 实施时把单件复制提炼为共享函数 `planFurnitureCopies`，供单件复制、工具条批量复制和剪贴板粘贴共同使用。单件仍由 `duplicateFurniture` 入口进入，但内部委托 `duplicateFurnitureGroup([id], zoneId)`，不再维护另一套落位逻辑。

以 200mm 为净间距，第一候选保持现有行为。其余候选按整组旋转后实际占地包围盒计算，单件时即该家具的占地宽高：

```ts
const right = groupBounds.w + 200
const down = groupBounds.h + 200
const offsets: Array<[number, number]> = [
  [200, 200],
  [right, down], [right, 0], [0, down], [right, -down],
  [-right, down], [-right, 0], [0, -down], [-right, -down],
  [right * 2, down], [right, down * 2], [-right * 2, down], [right, -down * 2],
]
```

### 2. 循环尝试并原子入列

每个候选都重新构造副本并执行硬校验，取第一个全组通过的位置，再通过既有 `objectUpdate` 一次入列。单件复制沿用原有名称、待选品状态、同空间 `layoutConfirmed=false` 和 `lastManualFurnitureEdit` 行为。

### 3. 修正校验盲区

每个副本使用 `officeFurnitureMoveProblem(zone, [candidate], [...existing, ...copies])`：当前空间既有家具和同组已校验副本都进入 `others`，因此会检查空间轮廓、布置区、入口/禁放区及家具重叠。批量场景任一件失败即放弃整个候选方向，不允许部分写入。

### 4. 兜底文案

全部候选失败时统一返回：`附近没有可放置副本的空位，请先挪动原模块或腾出空间`，替代笼统的「此位置超出空间边界」。

### 5. 分支与提交约定

052 与 053 使用同一分支 `hxy/layout-furniture-copy-mirror`，计划按 052→053 分两个 commit、最终一个 PR。当前两者均未提交、未推送，等待用户统一实测后明确授权。

## 影响范围与风险

- 复制落位核心位于 `frontend/app/stores/office.ts`；053 的批量与快捷键入口复用同一核心，避免行为分叉。
- 副本现在会与既有家具做重叠校验，不再允许静默重叠复制。
- 撤销、画布保存、自动排版刷新和确认失效沿用既有 `objectUpdate` 路径。
- 候选表是有限范围的附近搜索，不承诺在整个空间中寻找任意远的位置；全部失败时由用户腾出空间。

## 验证记录

| 日期 | 检查 | 结果 |
| --- | --- | --- |
| 2026-12-10 | 修复前运行新增 `e2e:multi-furniture` 用例 | 按预期失败：贴右边界返回旧越界错误且未复制；默认位与其他家具重叠仍写入；无空位返回旧笼统文案。 |
| 2026-12-10 | `pnpm build`（frontend/） | 通过。存在项目既有 Node 版本、重复自动导入与大 chunk 警告，无本次构建错误。 |
| 2026-12-10 | `pnpm e2e:multi-furniture`（本机 Edge） | 通过。覆盖小尺寸默认右下、贴右边界后落到下方、默认位被占时避让、全部不可用时报兜底文案且不写入。 |
| 2026-12-10 | `pnpm e2e:multi-furniture`（Playwright Chromium） | 通过；052 与 053 的新增场景及既有多选、旋转、镜像、尺寸弹窗和删除场景均通过。 |
| 2026-12-10 | `pnpm e2e:workflows` | 未通过：在 `e2e-workflows.mjs:762` 等待商品列表「人体工学椅 1」超时；未据此声称主流程回归通过。 |

真实业务页面人工实测尚未执行。浏览器专项均使用模拟 API，不等同于真实后端联调或业务验收。

## 交付边界

052 的行为修复已包含在当前工作区，053 继续扩展了同一复制核心。最终变更清单、垂直镜像影响和完整验证记录见 [LAYOUT-053](LAYOUT-053-furniture-batch-copy-paste-mirror.md)。当前不提交、不推送，等待用户实测。
