# FLOW-008 产品选型入口路由与预览工具归位

日期：2026-11-27
状态：已实现，入口上下文、正式任务重试和只读权限通过模拟验证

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

## 2026-11-30 评审收尾

评审确认三处入口行为已符合预期，补充处理三项收尾：

1. **保留入口上下文**：`productSchemeRoute` 新增可选上下文参数，只透传 `analysisId` 和 `renderExperiment`。空间核对的“进入家具排版”和顶部「产品选型」导航会带上这两个参数，刷新产品选型后仍能恢复图纸识别版本和效果图实验参数；模板副本入口只保留 `renderExperiment`，不沿用旧图纸 `analysisId`（模板副本是新空间，沿用旧识别结果会导致刷新覆盖），与 `e2e:space-template` 既有约束一致。`floorId`、`zoneId`、`mode`、`view` 仍由共享路由统一生成。
2. **修复 `e2e:product-scheme` 前置**：商品库组合的新建/旧服务降级已由 `e2e:product-combos` 覆盖，本专项不再从商品库 UI 创建组合，改为在 mock 中预置一个组合供产品选型下拉应用；旧脚本不再停在 `ProductComboPanel` 之前的“自选商品组合”断言，入口、模板路由、概念预览、正式效果图和空房间 3D 白模断言现在会实际执行。
3. **修正文档截图引用**：原链接指向未纳入版本控制的 `output/temp/` 本地文件，已移除；截图仅作为本地验证记录，不再以失效链接出现。

## 文件清单

### 实现文件

| 文件 | 修改内容与意义 |
| --- | --- |
| `frontend/app/utils/projectBenchRoutes.ts` | 新增共享 `productSchemeRoute`，固定产品选型页路径和查询参数；保留 `analysisId`、`renderExperiment` 上下文。 |
| `frontend/app/components/OfficeCanvas/SpaceReview.vue` | 页脚排版入口透传完整上下文；模板副本入口只保留 `renderExperiment`，不沿用旧图纸 `analysisId`。 |
| `frontend/app/components/AppTopbar.vue` | 顶部模板入口改用共享路由，不再漏掉 `view=products`；模板副本只保留实验参数。 |
| `frontend/app/composables/useWorkspaceNavigation.ts` | 顶部导航复用共享路由，文案改为“产品选型”，并透传上下文。 |
| `frontend/app/components/OfficeCanvas/CanvasToolbar.vue` | 产品选型顶部过滤 3D/AI，其他设计页保留；使用 `previewInFooter` 区分。 |
| `frontend/app/pages/canvas.vue` | 产品选型底部放置“3D 白模、AI 效果图”，按入口显式区分概念预览/正式方案，并允许空房间打开 3D 白模。 |

### 测试文件

| 文件 | 修改内容 |
| --- | --- |
| `frontend/scripts/e2e-product-scheme.mjs` | 预置组合替代旧商品库组合前置；更新产品选型文案，并增加底部 3D/AI 可见、顶部不重复及概念/正式/空房间断言的实际执行。 |
| `frontend/scripts/e2e-scheme-render-entries.mjs` | 新增入口专项：确认前概念预览、确认后正式方案、空房间 3D 白模。 |
| `frontend/scripts/test-product-scheme-route.mjs` | 共享路由单测：只保留 `analysisId`、`renderExperiment`，不泄漏当前路由其他参数。 |
| `frontend/package.json` | 新增 `e2e:scheme-render-entries` 和 `test:product-scheme-route` 命令。 |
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
- `e2e:product-scheme`：修复前置后通过；实际执行到商品组合下拉应用、Plan A/B、确认/取消方案选择、刷新后确认、概念预览、正式方案效果图及空房间 3D 白模断言。
- 本轮未调用真实生图，未修改后端接口。

### 2026-11-30 评审收尾验证

- 前端生产构建：通过（`corepack pnpm build`）。
- `test:product-scheme-route`：通过；仅保留 `analysisId`、`renderExperiment`，不泄漏 `mode`、`view`、`zoneId`、`floorId` 等其他 query。
- `e2e:space-review`：通过；从空间核对进入产品选型后 URL 保留 `renderExperiment=1`，其余图纸/空间/几何回归通过。
- `e2e:product-scheme`：通过；组合改为 mock 预置，旧商品库组合前置已移除，入口、模板路由、概念/正式效果图和空房间 3D 断言实际执行。
- `e2e:scheme-render-entries`、`e2e:project-floors`、`e2e:workflows`：通过。
- `git diff --check`：通过。
- 截图证据仅保存在本地 `output/temp/`，该目录不入库，因此不再在文档中提供失效链接。

## 2026-11-30 合并修复

- 「生成记录」打开正式方案历史。当前确认下失败的任务重试仍携带原确认 ID。记录关联的确认失效后可查看，并提示确认当前方案后重新生成。概念预览中查看正式失败记录时，引导从正式记录入口重试。
- 项目只读成员可以查看生成记录。弹窗的生成和重试操作使用项目编辑权限，并在发送请求前再次核验。后端继续校验楼层编辑权限。
- 在当前主分支的隔离合并候选运行 `corepack pnpm build`、路由单测、效果图入口专项、产品选型、空间复核、项目刷新和楼层、效果图、白模、工作流及 `MOCK_API=1` 冒烟。模拟入口专项覆盖正式重试保留确认 ID、历史确认不提供重试、概念窗口不重试正式记录、只读成员查看记录时没有画布写入和生图请求。未调用真实生图。

## 2026-12-02 项目清单空间入口补漏

- 问题：项目清单左侧「项目与楼层」点击空间只携带 `mode=design` 和 `zoneId`，遗漏 `view=products`，因此进入普通设计画布而不是新版产品选型。
- 修复：`ProjectFloorTree.vue` 复用 `productSchemeRoute()`；项目清单中的「去排版确认」、预检查排版入口、「返回继续设计」和 3D 定位也统一复用共享路由。
- 回归：`e2e-project-floors` 新增从项目清单左侧空间点击进入产品选型的断言，并覆盖已在普通设计画布时点击左侧空间升级视图。
- 评审加固：`productSchemeRoute()` 显式过滤空 `floorId`/`zoneId`，避免生成 `zoneId=undefined`；普通设计画布按钮改用稳定 `data-testid` 断言。
- 验证：`pnpm test:product-scheme-route`、`pnpm build`、`pnpm e2e:project-floors`、`pnpm e2e:product-scheme`、`pnpm e2e:workflows` 通过；浏览器回归 API 均为 mock，未执行真实后端集成。
- 复核说明：审查加固后在临时 worktree 重跑 `e2e:workflows` 时，原始提交与加固提交均停在商品联想词 `listbox` 等待；该失败与本次路由修改无关，未记为加固后的通过项。

## 未覆盖与既有专项状态

- `e2e:templates`（`e2e:space-template`）仍停在既有 mock 链路的早期断言（等待 `.review-rooms` 中的开放办公区，未进入模板对话框），本次没有继续扩展其测试数据，未将其标为通过；模板副本不沿用 `analysisId` 的约束由路由参数构造保证，并保留该脚本原有的 `doesNotMatch(/analysisId=TEMPLATE-TEST/)` 断言。
- `e2e:white-model` 此前追跑时曾停在既有“生成预览包含四个视角”断言；2026-11-30 评审修复轮重新运行已通过，但未据此宣称覆盖全部真实白模场景。
- 未执行完整前端 UI 全量回归，未修改后端接口，也未新增持久化数据。

## 2026-12-02 产品选型工作区 grid 布局

分支提交 `003d1da` 将产品选型 `.scheme-body` 改为两列两行 grid：画布位于左上，右侧工作流侧栏跨两行并贯穿主体全高，风格、3D 白模、AI 效果图、方案确认与生成记录组成的 footer 位于第一列第二行，与画布等宽。顶部仍不重复显示 3D/AI 入口，弹窗、生成参数和业务数据不变。

宽度不超过 1100px 时保持纵向 flex 回退，DOM 顺序为画布、侧栏、footer；内部滚动容器可滚动到 footer。手动排版底部“确认/重新调整排版”和“清空排版”的双列改动见 [LAYOUT-013](LAYOUT-013-layout-panel-ux.md#2026-12-02-手动排版操作双列布局)。

### 本轮补充回归与实际结果

- `pnpm build`：通过；构建仍有既有重复自动导入和大 chunk 警告，不作为本轮新增失败。
- `pnpm e2e:product-scheme`：通过。除既有桌面几何断言外，新增确认/重新调整两种状态的双列按钮同行、等宽且不溢出；600×860 下 footer 位于侧栏之后，滚动后“生成记录”完整可见并能实际打开、关闭弹窗。
- `pnpm e2e:module-recommendations`、`pnpm e2e:scheme-render-entries`、`pnpm e2e:single-space`：通过，覆盖共用排版编辑器、推荐响应式、概念/正式效果图入口和单空间共用流程。
- 复用现有 3001 前端开发服务执行 `pnpm e2e:workflows` 与 `MOCK_API=1 pnpm e2e:smoke`：通过。
- 上述浏览器用例均拦截 API，不调用真实后端或真实生图。桌面几何验证视口为 1536×1000；窄屏新断言在家具已清空的场景执行，不能替代各断点下有完整内容的视觉、文字密度和滚动人工验收。

## 2026-12-03 产品选型空间信息精简

产品选型将当前房名集中到顶部标题，空间列表仍用于切换房间。移除画布浮层的房名、用途下拉和重复宽深读数，也移除选品右栏重复的房名、用途和宽深摘要。画布「尺寸」开关控制图上毫米标注，布置区继续从画布工具栏进入。

空间用途依然可在空间核对中编辑，识别结果、模板和排版建议继续读取已有分类。产品选型页面的改动无需迁移数据或重新确认现有排版。

- `pnpm build` 通过。
- `pnpm e2e:module-recommendations`、`pnpm e2e:product-scheme`、`pnpm e2e:workflows` 和 `MOCK_API=1 pnpm e2e:smoke` 通过。专项断言覆盖尺寸开关、布置区入口、390px 视口的长标题和结束放置、款式推荐右栏及已有用途值的保留。
- 浏览器用例均使用模拟 API。未执行真实服务联调。
