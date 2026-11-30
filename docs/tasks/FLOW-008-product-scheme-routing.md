# FLOW-008 产品选型入口路由与预览工具归位

日期：2026-11-27
状态：已实现；评审修复与专项验证通过（`e2e:product-scheme` 仍受既有前置断言阻塞）

## 任务目标

1. 统一“进入家具排版”和“基于模板进入排版”的目标页面，避免同一流程落到不同页面。
2. 原设计页的“3D 白模”和“AI 效果图”入口移到产品选型工作区**底部预览区域**；顶部不重复显示，后续确认和记录按钮顺延。
3. 按截图将顶部“产品方案”入口改名为“产品选型”。

## 修改思路与逻辑

不复制页面或功能实现，只统一路由并恢复已有事件入口。

新增 `productSchemeRoute(floorId, zoneId)`，统一返回：

```text
/canvas?floorId={当前楼层}&mode=design&view=products&zoneId={当前空间}
```

- `SpaceReview` 页脚“进入家具排版”和空间模板事件都调用该函数。
- `AppTopbar` 的“查看空间模板 → 进入排版”也调用同一函数，补上此前缺失的 `view=products`。
- 顶部导航复用同一函数，不再单独拼一份产品选型 URL。
- 原有复核门禁不变；未满足复核条件时仍按现有规则处理，不用路由绕过。

## 3D 与 AI 入口归位

产品选型页使用 `previewInFooter`：顶部工具栏过滤 `white-model` 和 `render`，避免与底部重复；其他普通设计页仍显示原工具入口。

底部现有“3D 预览”位置改为“3D 白模”，并在其后新增“AI 效果图”：

- `3D 白模` → 已有 `showWhiteModel = true`。
- `AI 效果图` → 已有 `openRenderPreview()`。
- 后面的“生成方案效果图 / 去项目清单确认 / 生成记录”和生成图片依次顺延。

没有新增第二套 3D/AI 组件，也没有修改生成参数或业务数据。底部容器已有 `flex-wrap`，空间不足时后续内容自然换行，因此没有添加硬编码的 div 偏移样式。

## 2026-11-30 评审修复：概念预览与空房间白模

评审指出两处回归：

1. 从模板进入产品选型后、方案确认前，底部「AI 效果图」也打开正式方案弹窗，主按钮被确认门禁禁用；改动前普通设计页的概念预览入口因此丢失。
2. 未摆家具的房间无法打开 3D 白模。

原因与修复：

- `canvas.vue` 之前把弹窗的 `formal` 直接绑成 `isProductScheme`，导致产品选型页所有效果图入口都是正式模式。现改为按入口显式传模式：底部「AI 效果图」「生成记录」、白模「AI 概念效果图」和普通设计页工具栏「AI 效果图」打开概念预览；「生成方案效果图」和底部已确认方案缩略图打开正式方案。`confirmation-id` 只在正式模式传入，概念预览不携带确认 ID。
- 3D 白模按钮原按 `!schemeFurniture.length` 禁用，空房间直接不可用；白模本身只依赖已校准空间，场景由房间多边形生成墙体/地面，家具不是必需。现改为只在没有当前空间时禁用。
- 弹窗组件、白模组件和后端均未修改。

## 文件清单

### 实现文件

| 文件 | 修改内容与意义 |
| --- | --- |
| `frontend/app/utils/projectBenchRoutes.ts` | 新增共享 `productSchemeRoute`，固定产品选型页路径和查询参数。 |
| `frontend/app/components/OfficeCanvas/SpaceReview.vue` | 页脚排版入口和模板排版事件统一调用共享路由。 |
| `frontend/app/components/AppTopbar.vue` | 顶部模板入口改用共享路由，不再漏掉 `view=products`。 |
| `frontend/app/composables/useWorkspaceNavigation.ts` | 顶部导航复用共享路由，文案改为“产品选型”。 |
| `frontend/app/components/OfficeCanvas/CanvasToolbar.vue` | 产品选型顶部过滤 3D/AI，其他设计页保留；使用 `previewInFooter` 区分。 |
| `frontend/app/pages/canvas.vue` | 产品选型底部放置“3D 白模、AI 效果图”，按入口显式区分概念预览/正式方案，并允许空房间打开 3D 白模。 |

### 测试文件

| 文件 | 修改内容 |
| --- | --- |
| `frontend/scripts/e2e-product-scheme.mjs` | 更新产品选型文案，并增加底部 3D/AI 可见、顶部不重复的断言。 |
| `frontend/scripts/e2e-scheme-render-entries.mjs` | 新增入口专项：确认前概念预览、确认后正式方案、空房间 3D 白模。 |
| `frontend/package.json` | 新增 `e2e:scheme-render-entries` 命令。 |
| `frontend/scripts/e2e-workflows.mjs` | 同步导航文案断言。 |
| `frontend/scripts/e2e-project-floors.mjs` | 同步项目/楼层导航文案。 |
| `frontend/scripts/e2e-project-refresh.mjs` | 同步刷新流程中的导航文案。 |

没有保留对旧模板专项的项目、缓存、canvas 或复核模拟扩展；那些尝试超出本次范围，已撤回。

## 实际验证

- 前端生产构建：通过。
- 共享路由函数直接执行：通过；实际输出 `/canvas` + `mode=design` + `view=products` + 正确楼层和空间 ID。
- `e2e:workflows`：通过；导航、上下文和响应式布局通过。
- `e2e:project-floors`：通过；项目/楼层进入产品选型工作区通过。
- 本地真实项目成员页面：顶部显示“产品选型”，底部“3D 白模、AI 效果图”均能实际打开；顶部无重复入口，未提交生图，未修改真实排版。
- `git diff --check`：通过。

### 2026-11-30 评审修复验证

- 前端生产构建：通过（`corepack pnpm build`）。
- `e2e:scheme-render-entries`：通过；方案确认前「AI 效果图」打开「单空间效果预览」，提交请求不带 `confirmationId`；确认后「生成方案效果图」打开「方案效果图」，提交携带当前确认 ID；空房间「3D 白模」可打开，`data-furniture=0` 且仍有墙体。
- `e2e:render-preview`：通过，普通设计页概念预览未受影响。
- `e2e:white-model`：通过，普通设计页白模交互未受影响。
- `e2e:product-scheme`：仍未通过，停在既有商品库「自选商品组合」旧断言（当前页面已改用 `ProductComboPanel`，该测试前置未同步），因此本次不记为完整专项通过；本次入口行为由上述独立专项覆盖。
- 本轮未调用真实生图，未修改后端接口。

## 截图

- [底部 3D/AI 入口与后续按钮顺序](../../output/temp/FLOW-008-footer.png)
- [3D 白模从底部实际打开](../../output/temp/FLOW-008-3d-entry.png)

## 未覆盖与既有专项状态

- `e2e:product-scheme` 旧脚本在进入本任务页面前，停在既有“自选商品组合”提示前置条件，因此本次不记为完整专项通过。
- `e2e:templates` 旧脚本也未完成既有 mock 链路的完整运行；本次没有继续扩展其测试数据，未将其标为通过。
- `e2e:white-model` 此前追跑时曾停在既有“生成预览包含四个视角”断言；2026-11-30 评审修复轮重新运行已通过，但未据此宣称覆盖全部真实白模场景。
- 未执行完整前端 UI 全量回归，未修改后端接口，也未新增持久化数据。

本次没有提交代码。
