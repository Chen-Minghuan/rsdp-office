# LAYOUT-053 家具批量复制粘贴与垂直镜像

状态：052/053 已创建 PR，后续复核发现的问题由 LAYOUT-054 修复并待人工验收
更新日期：2026-12-12
负责人：hxy（AI 会话）
基线/交付版本：分支 `hxy/layout-furniture-copy-mirror`，[PR #91](https://github.com/Chen-Minghuan/rsdp-office/pull/91) 包含 052→053 两个提交；LAYOUT-054 后续修复已追加到同一 PR
关联：[LAYOUT-051 通道复制](LAYOUT-051-channel-copy-placement.md)、[LAYOUT-052 多方向落位](LAYOUT-052-duplicate-furniture-fallback-placement.md)

## 背景与需求

原空间设计存在三处缺口：家具只能从尺寸对话框单件复制；没有家具 Ctrl+C/Ctrl+V；镜像只支持水平方向，数据与渲染层没有 `mirrorY`。

需求定稿：

1. 选中家具支持 Ctrl+C / Ctrl+V。
2. 支持一个或多个家具模块直接批量复制。
3. 批量选择同样支持 Ctrl+C / Ctrl+V。
4. 支持水平、垂直镜像，单选和多选一致生效。

## 目标与验收

触发：设计模式下用 Shift/Ctrl/Cmd 点选或框选选中一个或多个家具，按快捷键或点浮动工具条按钮。
结果：复制粘贴与双轴镜像对单选/多选一致生效；副本整组平移并通过现有硬校验。

- [x] 单选/多选家具 Ctrl+C 后 Ctrl+V，可在同空间生成副本；输入框、模态框、拖动和放置状态沿用既有守卫。
- [x] 浮动工具条提供「复制」「水平镜像」「垂直镜像」，尺寸对话框提供单件双轴镜像。
- [x] 批量复制保持相对位置；任一件失败则整组换方向；全部失败不产生部分写入。
- [x] 复制/粘贴成功后选中整组副本，失败保留原选择；批量操作一次入列，可一次撤销。
- [x] 剪贴板为 session-only，刷新不恢复；跨空间粘贴明确拒绝且不写入。
- [x] `e2e:multi-furniture`、`e2e:delete-modules`、`e2e:channel-copy` 专项通过。
- [ ] 用户在真实页面验收快捷键手感、双轴镜像视觉和座椅净空语义。

## 实际实现

### 1. 整组复制与共享落位

`frontend/app/stores/office.ts` 新增 `planFurnitureCopies`，作为单件复制、工具条批量复制和剪贴板粘贴的唯一落位核心：

- 按整组旋转后占地包围盒计算候选偏移，第一候选仍为 `+200/+200`，其他候选覆盖右、下、左、上、斜向和第二圈。
- 所有副本保持原相对坐标，仅整体平移；逐件调用 `officeFurnitureMoveProblem`，同时避开既有家具和同组已放置副本。
- 任一件失败即放弃该方向；整组通过后才由一次 `objectUpdate` 入列。全部失败返回 `附近没有可放置副本的空位，请先挪动原模块或腾出空间`。
- 副本生成新 ID，清除组合/布局引用、商品绑定和确认状态；名称及模块几何快照保留。
- `duplicateFurniture` 委托 `duplicateFurnitureGroup`，尺寸对话框的单件复制因此自动获得相同能力。

新增 action：

```ts
duplicateFurnitureGroup(ids: string[], zoneId: string): string | null
copyFurnitureSelection(ids: string[], zoneId: string): boolean
pasteFurnitureClipboard(zoneId: string): string | null
mirrorFurnitureGroup(ids: string[], zoneId: string, axis: 'x' | 'y' = 'x'): string | null
```

### 2. Session-only 家具剪贴板

`furnitureClipboard` 保存 `{ zoneId, items }`，通过 `JSON.parse(JSON.stringify(items))` 对选中家具做快照，避免 Vue 响应式 Proxy 导致 `structuredClone` 失败。完整字段在复制时保存，实例字段在生成副本时统一剥离。

- 不写入 `localStorage`，加载本地状态时也强制置空；应用房间方案会清空快照。
- 家具与通道剪贴板互斥：最后一次复制决定 Ctrl+V 的粘贴类型；复制家具会取消通道放置，复制通道会清空家具快照。
- 跨空间粘贴返回 `请切换到复制来源空间后再粘贴`，不自动映射坐标、不写入。
- 直接复制与粘贴成功后，画布选中新增副本；失败保留原选择。

### 3. 键盘与 UI

`CanvasBoard.vue` 在输入框和模态框守卫之后处理 Ctrl/Cmd+C、Ctrl/Cmd+V：

- 设计模式且存在选中家具时，Ctrl/Cmd+C 保存家具快照。
- 存在家具快照且画布空闲时，Ctrl/Cmd+V 粘贴家具。
- 没有家具快照时保留既有通道 Ctrl+V；不新增 Ctrl+X。
- 工具条新增 `duplicate-selection`、`mirror-y-selection`；原水平镜像入口保留。
- 尺寸对话框新增 `size-dialog-mirror-y`，水平/垂直按钮放在同一网格单元，避免增加弹窗固定高度；单件复制按钮标为「单个复制」，与工具条支持批量选择的「复制」入口区分。

### 4. `mirrorY` 全链路

`FurnitureObject.mirrorY?: boolean` 为向后兼容的可选字段，旧数据缺省视为 false，不升级持久化版本、不需要数据库迁移。

- 2D：`CanvasBoard.vue` 增加 `scaleY(-1)`；`LayoutPlanPreview.vue` 的 SVG 同时消费 x/y 镜像。
- 几何：`furnitureFootprint.ts` 对 L 型桌主台面与侧翼做纵向翻转，再执行旋转和碰撞检查；相关类型与自动布局候选签名同步纳入 `mirrorY`。
- 座椅：`officeAutoLayout.ts` 在旋转前交换座椅南北侧；`officeManualPlacement.ts`、`layoutPlanning.ts` 使用同一净空语义。
- 3D：`workstationSeating.ts` 翻转示意椅纵向位置；`procedural.ts` 通过内部 Group 的 `scale.z=-1` 翻转家具本体，根 Group 保持调用方位置和旋转，避免后添加的示意椅被二次翻转。
- 效果图：前端 `renderPreview.ts` 与后端 `RenderPreviewScene.FURNITURE_FIELDS` 均保留 `mirrorY`；后端 L 型桌轮廓执行同样的双轴镜像。`RenderLayoutContext` 的朝向统计区分垂直镜像状态。

### 5. 通道测试脚本修正

`e2e-channel-copy.mjs` 原先用 `locator.dispatchEvent('contextmenu', { button: 0, ctrlKey: true })` 模拟 macOS 的同次 Ctrl 点击菜单事件，但实际事件没有携带这些 MouseEvent 属性，导致测试把刚启动的通道放置取消。

现改为显式构造 `new MouseEvent('contextmenu', { bubbles: true, button: 0, ctrlKey: true })`。Edge 与 Chromium 均在原断言复现；修正模拟方式后 Chromium 全脚本通过。本项只修测试事件，没有改通道业务代码。

## 影响范围与风险

- 前端涉及 store、画布组件、家具类型、占地/布局/碰撞工具、2D/3D 渲染与专项测试；后端仅扩展效果图快照字段、镜像几何和朝向统计。
- 批量复制和镜像均为原子操作；一次操作对应一次历史记录。
- 附近候选位置全部不可用时会拒绝复制，不做全空间无限搜索。
- 跨空间粘贴本期不做；后续若允许，需要另立坐标映射与边界规则任务。
- 垂直镜像改变 L 型桌翼侧和座椅前后语义，几何与程序化模型测试已通过，但最终视觉效果仍需人工验收。

## 验证记录

| 检查 | 实际结果 |
| --- | --- |
| `pnpm build`（frontend/） | 通过。存在项目既有 Node 版本、重复自动导入与大 chunk 警告，无本次构建错误。 |
| `pnpm e2e:multi-furniture` | Edge 与 Playwright Chromium 均通过；覆盖 052、多选/批量复制、Ctrl+C/V、跨空间拒绝、刷新清空、原子失败、双轴镜像和一次撤销。新增用例并入现有脚本，未另建 `e2e-furniture-copy-paste.mjs`。 |
| `pnpm e2e:delete-modules` | 通过。 |
| `pnpm e2e:channel-copy` | 修正测试 MouseEvent 构造后，Chromium 全脚本通过。 |
| `pnpm test:furniture-footprint` | 通过；含垂直镜像 L 型桌主台面/侧翼坐标。 |
| `pnpm test:furniture3d` | 通过；含内部 Group `scale.z=-1`、占地与落地不变。 |
| `pnpm test:auto-layout` | 通过；含垂直镜像座椅侧及 L 型桌双轴镜像净空。 |
| `pnpm test:white-model` | 通过；含垂直镜像示意椅坐标。 |
| `pnpm test:layout-planning` | 通过。 |
| `mvn -f backend/pom.xml -Dtest=RenderSpatialControlTest,RenderLayoutContextTest,RenderPreviewServiceTest test` | 31 项通过，0 失败、0 错误。新增后端镜像用例在旧实现上先失败，实现后通过。 |
| `pnpm e2e:workflows` | 未通过：在 `e2e-workflows.mjs:762` 等待「人体工学椅 1」超时；未记为主流程通过。 |
| `pnpm e2e:white-model` | 未通过：在 `e2e-white-model.mjs:162` 等待「适配度 94.4 / 100 · 同品类 · 商品名称或规格名」超时；未记为白模浏览器全链路通过。 |

浏览器专项使用模拟 API。真实后端联调、真实生图、人工视觉与业务验收未执行；独立 lint/typecheck 和统一 CI 未执行。以上为定向验证，不声称全量前后端回归通过。

## 知识点与学习总结

- 复制功能的核心不是生成对象，而是为整组找到同时满足所有硬约束的位置；共享落位函数可避免按钮与快捷键行为分叉。
- 批量操作要先在临时候选集中完整校验，再一次性写入，才能保证原子性和一次撤销。
- 镜像字段必须同时进入显示、真实占地、座椅净空、方案签名和后端快照，否则会出现“看着翻转了，校验仍按旧方向”的不一致。
- 浏览器合成事件需要正确的事件接口；普通 Event 与 MouseEvent 的修饰键差异可能让测试模拟偏离真实交互。

## 交付状态

052 与 053 已按两个 commit 创建 [PR #91](https://github.com/Chen-Minghuan/rsdp-office/pull/91)，未合并。后续精确复现发现镜像校验、Java 确认、识别粘贴门禁、紧凑复制、副本提示和配椅朝向六项问题，由 [LAYOUT-054](LAYOUT-054-furniture-validation-door-wall.md) 修复；后续修复已追加到同一 PR，等待用户实测。
