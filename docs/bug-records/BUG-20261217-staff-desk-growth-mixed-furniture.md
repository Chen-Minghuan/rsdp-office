# BUG-20261217 选品页职员桌扩展手柄规则修复

## 现象

房间含独立椅子时，四种职员桌的「+」扩展入口会一起消失。混合家具问题修复后，用户进一步明确规则：**单件已经选品的职员桌不得出现扩展手柄；尚未选品的职员桌无论是否打开选品页，都应保留扩展能力。**

当前目录需同时覆盖职员直线桌、弧形职员 L 桌、职员 L 桌和职员 Y 桌，不能只修直线桌。

## 根因与规则修正

### 混合家具导致全局消失

`manualFurnitureGrowthHandles(items)` 曾在生成任何手柄前使用：

```ts
items.some(item => !supportedKind(item) && !item.manualChainOrder)
```

只要同一房间存在独立椅子、沙发、柜体等非职员桌对象，就直接返回空数组。这是四种桌型共同失去入口的共享算法问题。

### 页面阶段与单件选品状态不能混用

`view=products` 只表示当前打开选品页，不表示每件家具均已选品。单件是否已选品统一使用 `hasSelectedProduct(item)`：`productId` 非空或存在有效 `productSelection.product` 快照。

## 修复

- 非职员桌对象不再关闭整个房间的扩展能力；碰撞试算仍使用完整 `items`，椅子、柜体等继续阻挡候选位置。
- 已选品桌件仍参与组合结构、连接关系和碰撞，但不生成自己的扩展源；同组未选品桌件不受连坐。
- 选中已选品桌件时，不再通过共享 `manualUnitId` 间接显示同组其他桌件的手柄；显式选中未选品桌件仍可扩展。
- `store.growManualFurniture` 同步复核单件选品状态，过期手柄或直接调用不能绕过门禁。
- 新增家具继续清空商品绑定，扩展后目标房间家具转为排版待确认。
- 总览右下角重复的「按住对照原图 / 放大核对当前空间 / 显示全部空间」移除；底图开关留在设置，适屏与显示全部空间留在缩放工具栏。

## 验证

- 混合家具回归先在旧实现失败：`desk-straight-desk-only 在确认选品且房间有独立椅子时仍应显示加号`；修复后转绿。
- 新选品门禁回归先在旧实现失败：`desk-straight-desk-only 已选品后不得显示加号`，实际为 4、预期为 0；修复后转绿。
- `pnpm test:manual-furniture-growth` 通过：四种未选品桌分别及共同与椅子混合时均有入口；四种已选品桌均无入口；仅 `productId` 或仅有效快照均按已选品处理；同组「已选＋未选」只关闭已选件；直接调用不能绕过；椅子仍阻挡候选位置。
- `pnpm e2e:manual-desk-groups` 通过：四种桌型在 `view=products` 中先验证已选品无手柄，再以未选品状态实际点击新增；独立椅子保留，新增后排版待确认且可继续扩展。
- `pnpm test:room-layout-paste`、`pnpm test:furniture-footprint`、`pnpm test:mixed-layout`、`pnpm build`、`pnpm e2e:room-context-actions` 通过。
- 截图：`frontend/test-results/manual-desk-product-selection-growth.png`，为 Chromium + 模拟 API，不替代真实业务验收。
- `pnpm e2e:catalog-selection` 后段停在旧 `getByRole('alert')` 单一定位：页面同时存在「附件列表响应无效」和描述搜款失败提示，未计为通过；本轮未重跑该旧脚本。

真实账号、真实后端和人工业务验收待执行。本修复尚未提交、推送或部署。
