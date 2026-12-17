# BUG-20261216 手动组显式子集拖动带动整组

日期：2026-12-16
分支：`hxy/manual-desk-groups`
关联任务：[LAYOUT-057](../tasks/LAYOUT-057-manual-desk-groups.md)
状态：已修复，真实鼠标回归通过，待人工实测

## 现象

在一个手动组中通过 Ctrl/Cmd 取消选择部分家具，只保留两件选中后拖动，其他未选中件也一起移动，无法只调整显式子集。

## 根因

非加选按下家具时，代码只要发现该件有 `manualGroupId` 就重新把拖动 ID 扩展成整组，没有优先保留当前已存在的显式子集。`manualFurnitureWholeGroupSelected` 虽能区分整组和子集，但没有参与拖动 ID 的选择。

## 修复

- 当前多选包含被按下家具、且不是完整手动组时，保持原选中 ID 数组并只拖动该子集。
- 完整组已选时仍保持整组拖动；无位移第二次点击才进入单件的原交互不变。
- 点击不在显式子集中的其他组成员时，仍按原规则选择整组。
- 桌间净距在选中与未选中状态都不自动显示，保留离墙尺寸、单件尺寸和主动测距工具。

## 验证

- `pnpm e2e:manual-desk-groups` 使用真实鼠标建立三张 L 同排，Ctrl 取消中间件后拖动首尾两件：两件均实际移动，中间件 X/Y 完全不变，随后撤销恢复。
- 同一专项断言多选时 `[data-clearance-kind="group"]` 为 0，离墙 `[data-clearance-kind="wall"]` 仍存在。
- `pnpm build`、`pnpm test:manual-furniture-growth` 通过。

## 遗留

验证使用本机 Chrome 与模拟 API，真实账号及人工业务验收未执行。
