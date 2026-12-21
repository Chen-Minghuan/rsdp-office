# SPACE-001 房间设置面板

## 背景与目标

空间核对画布原先点击选中空间的名称标签，只弹出简易浮层（名称、用途、矩形宽高）。按原型与需求说明，升级为「房间设置」面板：

- 房间名称：可输入下拉，保留识别原名。
- 空间分类：9 项内置 +「+」自定义，下拉项与整层色块一致。
- 开间 / 进深 / 净高度：按实际字段展示并标明 mm；开间、进深支持手动输入与 10 mm 步进。
- 展示分类与标准用途分别保存，排版继续使用既有标准用途语义。
- 模板保存展示分类，应用模板后分类与色块一并恢复。

入口不变：`SpatialCanvas` 的选中空间名称标签 → `spaceLabel` → `SpaceReview.onSpaceLabel()`。

## 字段与数据来源

| 面板字段 | 存储 | 说明 |
| --- | --- | --- |
| 房间名称 | `ZoneObject.name` | 可输入下拉；候选为当前楼层已有名称去重（最多 8 条），允许任意新名称，trim 后非空、最长 40 字 |
| 空间分类 | `ZoneObject.displayCategory`（新增） | 内置 9 项编码复用标准用途值；自定义为 `CUSTOM:<名称>` |
| 标准用途 | `ZoneObject.zoneType` | 在房间设置选择内置分类时同步；自定义展示分类保留原用途 |
| 开间 | `zoneMeasurements().width` → `resizeZoneByMm()` | 矩形局部长边，非"较长边自动判定"，避免旋转后两值对跳 |
| 进深 | `zoneMeasurements().depth` → `resizeZoneByMm()` | 同上 |
| 净高度 | `ZoneObject.clearHeightMm`（新增） | 缺省 2800 mm，属设计输入而非识别结果 |

净高度不进后端复核快照（`OfficeSpaceReviewSupport.SNAPSHOT_FIELDS`），因此改净高度不影响平面复核；净高度进入前后端效果图快照，旧效果图随之待更新。展示分类不进效果图快照，纯展示改动不让效果图过期。

## 配色

`utils/spatial/spaceColors.ts` 扩展为内置 9 项一类一色。

**自定义分类复用功能分区的既有配色算法**：`nextUniqueSpaceColor()` 先取 12 色板中未占用的颜色，用尽后按黄金角递推补色并去重。功能分区的 `nextZoneColor()` 现在委托同一函数，行为不变（`test:space-structure` 通过）。

关键差异在于**颜色创建时分配一次并持久化**，而不是每次渲染现算：

- 新建自定义分类时分配基色，保存到 `ZoneObject.displayCategoryColor`。
- 其它房间选用同一分类时读取已存基色（`savedCustomCategoryColor`），整层同色。
- 填充色/描边色由基色派生（`colorPairFromBase`），避免大面积过深色块。
- 增删房间、刷新、跨设备都不改变既有分类颜色，也不会像哈希色板那样撞色。
- 极早期草稿只有分类编码、未存基色时，保留原哈希配色作为兼容回退。

画布填充、右侧列表色块、空间树回退色、模板预览统一走 `zoneSpaceColor()` / `spaceCategoryColor(displayCategory, displayCategoryColor)`。

**功能分区优先级不变**：既有契约是"已加入功能分区的空间按分区色展示"（`test-space-structure.mjs` 对此有断言），本次不修改。面板在检测到当前房间属于某个功能分区时显示提示「该房间已加入功能分区「X」，画布与列表按分区颜色展示」，避免改分类后画布不变色被误认为失效。

`SPACE_ERROR_COLOR` 红色仍是状态覆盖，复核通过自动恢复分类色，红色期间不改写分类数据。

## 交互与边界

- 面板按**打开时的 `labelZoneId`** 保存，编辑期间切换选中不串数据；`watch(selectedId)`、工具切换、相机缩放/平移、`cancelInteraction` 统一走 `closeLabelEdit()` 清理草稿与下拉状态。
- Esc 只关闭面板并 `stopPropagation`，不连带取消空间选中或轮廓编辑。
- 步进按钮 `type="button"` + `@pointerdown.stop`，避免表单误提交与画布拖拽；步进以当前输入值为基准 ±10 mm，不取整（4505 → 4515），结果 ≤0 或非法时提示且不修改。
- 步进与输入只改草稿，点保存才写几何；面积仍由几何派生。
- 保存前统一校验名称、尺寸、净高度，校验失败不关闭面板、不部分写入。
- 未校准：尺寸留空并显示"待校准"，输入与步进禁用；异形空间：显示包围盒参考值并禁用，引导走「编辑轮廓」，不用外接矩形代替真实轮廓。
- 画布顶部「用途」与面板共用分类：自定义展示分类保留，其余随标准用途同步。

## 改动文件

前端：
- `app/types/office.ts`：`ZoneType` 增加 `BATHROOM`；`ZoneObject` 增加 `displayCategory` / `clearHeightMm`
- `app/types/spatial.ts`：`SpatialSpace.displayCategory`
- `app/utils/spatial/spaceCategories.ts`（新增）：分类常量、文案、单向同步、候选生成、净高度回退
- `app/utils/spatial/spaceColors.ts`：9 项配色 + 自定义稳定哈希色
- `app/utils/spatial/review.ts`、`app/utils/spaceStructureDraft.ts`、`app/components/SpatialStructureSection.vue`、`app/components/OfficeCanvas/SpatialCanvas.vue`、`ReviewRoomList.vue`、`SpaceTemplatePlan.vue`：着色统一走展示分类
- `app/components/OfficeCanvas/SpaceReview.vue`：面板结构、草稿、校验、步进、状态清理
- `app/assets/css/space-review.css`：面板样式
- `app/utils/whiteModel.ts`：墙高按净高度，通高柱/井道不超过净高
- `app/utils/spatial/spaceTemplate.ts`：模板恢复展示分类
- `app/utils/renderPreview.ts`：快照携带 `clearHeightMm`

后端：
- `RenderPreviewScene.java`：`ZONE_FIELDS` 增加 `clearHeightMm`
- `RenderArchitecturalOpenings.java`：`Result` 增加 `wallHeightMm`，缺省回退 2800
- `RenderSceneGuide.java`、`RenderSpatialControl.java`：引导图墙高与取景改用场景净高度

测试：
- `scripts/test-space-categories.mjs`（新增，对应 `pnpm test:space-categories`）
- `scripts/test-white-model.mjs`：净高度与通高柱断言；补 `spaceCategories` 模块映射
- `scripts/test-mixed-layout.mjs`：补 `spaceCategories` 模块映射
- `scripts/e2e-space-review.mjs`、`e2e-space-template.mjs`：尺寸输入改 `data-testid`；分类改真实下拉点击；新增步进/取消/净高度/自定义分类回归

## 2026-12-17 实施与验证

分支 `hxy/space-settings-panel`，在 worktree `D:\rooom\rsdp-office-space-settings` 实施，基于 `dev/hxy` = `upstream/main`（90cb6291），主 checkout 的其他任务改动未受影响。

已执行：

- `pnpm build` 通过。
- 纯逻辑：`test:space-categories`（新增，含基色持久化、15 个自定义分类不撞色、候选携带颜色）、`test:white-model`、`test:space-structure`（验证分区配色算法下沉后行为不变）、`test:mixed-layout`、`test:layout-planning`（含新增模板展示分类断言）、`test:layout-facilities`、`test:obstacle-window` 全部通过。
- `e2e:space-settings`（新增，模拟 API，自起独立预览服务）通过：字段默认值、名称候选、10 mm 步进与不取整、取消不落库、分类同步标准用途、自定义分类、净高度保存、刷新保留、整层同分类同 fill、768/1024/1600 三档窗口面板边界、异形与未校准降级。
- `e2e:white-model`（模拟 API）通过：3D 白模点选、绑定商品、旋转、拖动、通道冲突与推荐门禁等既有场景未受净高度改动影响。
- `mvn -f backend/pom.xml test -Dtest='RenderPreview*,OfficeSpaceReview*'` 退出码 0。
- 基线对照：在 `dev/hxy` 临时 worktree 重跑 `e2e:space-review`，与本分支同样停在「去校准」按钮可见性等待（基线脚本 589 行 / 本分支 597 行），判定为主线已有问题，不是本次引入；临时基线 worktree 已清理。
- 本次开发中出现过一处自引入回归：尺寸保存完全不生效。根因是 number 输入 `min="1" step="10"` 触发原生 stepMismatch 拦截 submit，已通过表单 `novalidate` + 自主校验修复，详见 [BUG-20261217](../bug-records/BUG-20261217-room-settings-native-step-validation.md)。
- `git diff --check` 通过。

未执行：真实后端/PostgreSQL、真实账号、人工业务验收；项目未配置独立 lint/typecheck 与统一 CI。未提交、未推送。


## 首版限制与未覆盖

- 自定义分类随 `ZoneObject.displayCategory` 落在画布 `objects` 中持久化，**仅在当前楼层方案内有效**，不跨楼层、不跨方案共享；未建立独立工作区字典表。
- 某自定义分类的所有房间被删除后，该分类从候选中消失（历史房间数据本身仍完整）。
- 自定义分类与 `BATHROOM` 没有专属排版/推荐规则，按通用逻辑处理。
- 真实后端/PostgreSQL、真实账号、人工业务验收未执行；项目未配置独立 lint/typecheck 与统一 CI。

## 2026-12-17 PR #118 合并修复

- 房间设置仅在标准用途实际变化时提交 `zoneType`。在两个自定义展示分类之间切换时，原轮廓、空间复核和家具排版确认保持有效。模板比较会识别展示分类和基色变化。
- Java 模板快照保存及读取 `displayCategory` 和 `displayCategoryColor`。旧模板省略这两个字段时仍使用标准用途和默认配色。顶栏下拉、识别用途映射和应用模板共用标准用途定义，`BATHROOM` 往返保留。
- 白模的开口、立体门窗及 Java 效果图清单按同一净高上限裁剪。净高 1950 mm 时门扇、门洞和窗顶均为 1950 mm。净高不超过窗台时跳过窗洞，效果图清单保留未解析记录。
- 前端生产构建、八组纯函数及房间设置、模板、白模、空间结构、几何清空、建筑标注、柱形门洞、主工作流与模拟冒烟通过。完整空间核对在修复版和主线基线均停在「去校准」断言。Java 全量重跑 1,037 项、0 失败、129 跳过。真实后端浏览器联调与人工业务验收未执行。

## 2026-12-18 项目自定义分类管理

- 空间核对工具条支持选用项目内的自定义展示分类、通过房间设置新增分类，以及在「管理分类」中删除。项目内各楼层共享候选，旧草稿中仍在使用的自定义分类可继续选用。
- 删除会让当前画布沿用各房间已保存的标准用途，保留轮廓、家具和确认状态。按照分类代次校验旧草稿和还原方案，避免同名重建恢复旧绑定。历史画布快照保留原有字段。
- 项目成员按现有项目读取权限查看分类，按编辑权限新增和删除。空间模板保留展示分类、基色与可选代次。
- 前端生产构建、分类/白模/排版纯逻辑检查及房间设置、批量改名、框选删除、房间右键和主工作流的模拟浏览器回归通过。Java 全量测试在启用隔离 PostgreSQL 的环境中完成，1,051 项通过，无失败、错误或跳过。人工业务验收未执行。

## 2026-12-21 旧版项目分类兼容

画布和模板回读旧版 `spaceCategory` 及代次时使用当前展示分类字段，保留原名称和标准用途。项目候选读取各楼层最新画布中的旧分类。读回的历史快照保留原文，正常保存画布时使用当前字段。已有展示分类优先，已删除的分类仍按项目规则和代次处理。

旧版分类表允许空代次后，新建分类与主线约定一致，存量代次和归档状态继续有效。

验证通过前端构建、分类与模板纯逻辑、房间设置及主工作流模拟回归。启用隔离 PostgreSQL 的 Java 全量 1,066 项通过，另验证旧表升级后可新建空代次分类。人工业务验收未执行。
