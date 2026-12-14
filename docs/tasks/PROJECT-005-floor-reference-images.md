# PROJECT-005 楼层参考图与历史楼层商品小计

状态：已实现待验收（单元测试与模拟 API 的 UI 回归通过；真实后端 + 数据库联调未执行）
更新日期：2026-12-07
负责人：开发 A（Claude 实施）
基线/交付版本：PR #22（`4632cf8`），远端合并提交 `46bb590`；合并后修复见下文。
关联：[PROJECT-004](PROJECT-004-project-members.md)（项目级参考图与成员权限）、[QUOTE-001](QUOTE-001-project-quotation.md)（报价快照来源）、[FLOW-007](FLOW-007-product-scheme.md)（方案页）

## 目标与验收

触发：楼层需要自己的参考图（与项目级参考图分开）；方案页在存在已确认报价时展示历史楼层商品小计。
结果：楼层参考图经 `PUT /api/v1/office/projects/{projectId}/floors/{floorId}/references` 整体替换保存；项目总览页上传/删除/刷新恢复，上传与保存期间禁用交错编辑，完成后可继续操作并刷新恢复，只读成员无编辑入口；画布工具栏弹层展示当前楼层参考图。方案页历史楼层小计取最新 CONFIRMED 报价快照中当前楼层行小计合计，缺价行（subtotal 为 null）不计入并红色提示，报价行与页面商品（productId+数量）严格一致时才展示，并标为历史快照，显示报价版本和确认时间。
范围：楼层参考图复用项目级校验与上传接口，不新建附件表；报价展示为只读展示，不改变报价生成与确认流程。

- [x] `office_design_floor.reference_images` 迁移（text 列，幂等）并注册 SchemaInitializer
- [x] PUT 接口整体替换；上限 10 张、仅本站 `/uploads/images/` 前缀、拒绝 `..`、名称 ≤200 字符；null/空列表即清空
- [x] 接口要求项目 EDIT 权限；楼层不存在或跨项目楼层拒绝且不产生写入
- [x] 项目总览页上传→保存→刷新恢复；上传期间禁用删除和重复上传，保存期间禁用编辑；连续编辑后刷新恢复；保存失败显示 role=alert
- [x] 只读成员（无 EDIT 权限）不显示上传/删除入口，后端仍独立鉴权
- [x] 画布工具栏「参考图」弹层展示当前楼层参考图
- [x] 参考图单列展示，最大高度随实际画布高度与视口变化；多图内部滚动，悬停当前图片显示大图预览，点击保留新窗口打开
- [x] 方案页历史楼层小计/缺价提示/无报价/商品数量变化/同楼层换房/版本与时间/演示模式的展示口径
- [ ] 真实后端 + PostgreSQL 的端到端联调（本次未执行）

## 2026-12-02 单列、高度联动与悬停预览

- `CanvasBoard` 通过既有 `ResizeObserver` 暴露实际画布高度，`CanvasToolbar` 以画布高度减去弹层标题高度作为列表最大高度；尚未测得画布高度时回退为 288px，避免初始零值产生负高度。
- 弹层使用单列；10 张参考图时在列表内部滚动，可滚动到最后一张并继续预览。原图链接的 `href`、`target="_blank"` 与 `rel="noopener noreferrer"` 保持不变。
- 缩略图复用 `ProductImagePreview size="small"`：图片加载成功后，悬停当前图片显示 Teleport 大图，切换图片更新预览，移出后关闭；没有另写一套预览定位逻辑。
- `e2e:floor-references` 扩展为有效 PNG mock、两张图切换、移出关闭、10 图真实溢出与末尾预览、弹层不超过画布底部、高度回退及 resize 同步。`e2e:project-floors`、`e2e:space-review` 和 `e2e:single-space` 同步补项目树与两种空间树的单列和长文本回归。
- 实际验证：JDK 21 下 `mvn -f backend/pom.xml test` 共 594 项，0 失败、0 错误、27 跳过；跳过项为数据库环境门控，不计为 PostgreSQL 验收。前端 `pnpm build` 及六项浏览器验证（含 `MOCK_API=1 pnpm e2e:smoke`）均通过，所有浏览器 API 均为模拟。构建仍有既有重复自动导入与大 chunk 警告；未配置独立 lint/typecheck，未执行 CAD 测试（本分支无 CAD 改动），真实后端、数据库与业务验收仍未执行。

## 2026-11-26 合并后修复

- 上传尚未结束时，删除已有图片会先触发保存，随后上传结果曾被保存中保护直接丢弃。共用编辑器在上传期间同时禁用重复上传与删除，事件处理也核验上传状态；沿用父级保存期间的禁用策略，完成后恢复编辑。
- 历史楼层小计不再显示为“最终报价”，完整时显示“最近确认的楼层商品小计”，缺价时显示“最近确认的已报价商品小计”。始终显示对应报价版本、确认时间和历史快照提示；当前参考金额保留，演示模式不伪造确认报价。完整方案版本失效联动仍属 QUOTE-001 待办。
- `e2e:floor-references` 按新禁用策略更新，覆盖上传期间删除被拦截、保存期间无编辑入口、连续新增/删除后刷新回读、失败重试与只读权限。`e2e:proposal-quote` 补同楼层换房、版本和时间、过期记录与演示场景。

实际验证：`pnpm build`、`e2e:floor-references`、`e2e:proposal-quote`、`e2e:project-floors`、自建预览服务上的 `e2e:workflows` 与 `MOCK_API=1 e2e:smoke` 均通过（浏览器测试全部拦截 API）。Java 专项 `OfficeProjectServiceTest,OfficeProjectControllerTest,ProjectQuotationServiceTest,OfficeFloorSavePostgresTest` 共 54 项，53 通过、1 跳过；数据库专项因未设置 `RSDP_TEST_POSTGRES_URL` 未运行，不能视为真实数据库验收。`git diff --check` 通过，真实后端联调未执行。

## 2026-12-04 楼层参考图悬停预览

- 画布工具栏参考图缩略图复用商品目录的 `ProductImagePreview`（`size="small"`），图片加载成功后悬停显示 Teleport 到 `body` 的完整大图，连续切换只保留当前项预览，移出后关闭。固定比例容器保留单列布局、列表滚动和弹层高度联动；缩略图与预览均完整等比显示，不再裁切缩略图。
- 保留原 `<a>` 的 `sameOriginAssetUrl` 地址和新标签打开行为，不启用 lightbox 或点击降级；共享组件继续抑制触摸指针的悬停预览。无接口、数据或后端改动。
- `e2e-floor-references.mjs` 为弹层图片补充有效 PNG mock，覆盖图片加载、两项连续悬停及来源切换、单预览、移出关闭、合成触摸指针和原图新标签打开，并断言缩略图与大图使用 `object-fit: contain`、大图完整位于视口内；保留既有六图单列、内部滚动及画布高度联动断言。
- 同分支 `e2e-project-floors.mjs` 补充长项目/楼层/负责人/空间名、192px 窄侧栏、编辑输入框与长错误文本回归，验证内容截断且操作按钮不横向溢出。

实际验证（分支 `zwx/feat-floor-tree2`，功能提交 `1c39614`，2026-12-04 复跑）：`pnpm test:product-image-preview`、`pnpm build`、`pnpm e2e:floor-references`、`pnpm e2e:project-floors`、`pnpm e2e:product-scheme`、`pnpm e2e:workflows` 与 `MOCK_API=1 pnpm e2e:smoke` 均通过，`git diff --check` 通过。浏览器用例的 API 与图片来源均为模拟，触摸行为由合成 pointer 事件验证；未执行真实后端、真实图片服务或真实触摸设备验收。构建仍有既有重复导入与大 chunk 警告，不影响本次构建成功。本分支无 Java/CAD 改动，未运行对应测试。

## 现状与依赖

- 楼层参考图使用共享 `validateReferenceImages` 校验；项目级参考图功能已于 2026-12-10 退役，见 [PROJECT-006](PROJECT-006-fixed-project-reference-cover.md)，楼层契约和上传链路不变。
- 报价快照来自 `GET /api/v1/office/projects/{projectId}/quotation/latest`（QUOTE-001）；页面商品口径为空间有清单取清单、无清单取画布家具。
- 前端 `ProjectReferenceImagesEditor` 为通用编辑器（grid/names/hidden 三种列表模式），持久化由父组件负责。

## 实施步骤

- [x] 迁移 + 实体/DTO 字段 + SchemaInitializer 注册
- [x] Service `updateFloorReferences`（鉴权→楼层归属→校验→JSON 序列化落库）与 Controller 端点
- [x] 前端 `useWorkspaceApi.updateFloorReferences`、总览页编辑器接入（单调序号防乱序、请求前固定项目/楼层 ID）、工具栏弹层、权限门控
- [x] 方案页最终报价展示（缺价口径、快照一致性判定）
- [x] Java 单测与 e2e 补充、验证记录
- [x] 更新进度表与架构文档

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-11-25 | 楼层参考图存 `text` 列（项目级为 JSONB），同一 `[{url,name}]` JSON 契约由服务层 Jackson 序列化 | 迁移 `20261124_office_floor_reference_images.sql`；读写异常按空列表降级 | 文档写明列类型差异，避免后续误改 |
| 2026-11-25 | 前端保存用按 `projectId/floorId` 的单调序号防乱序，请求前固定 ID | 5e5402c 修复响应乱序覆盖与切楼层串写 | e2e 场景 2 固化该回归 |
| 2026-11-25 | 最终报价仅在报价行与页面商品严格一致时展示；缺价行不计入合计但计入提示 | c15356b/128b78a；防止报价后改商品仍显示旧价 | e2e-proposal-quote 场景 5 固化 |
| 2026-11-25 | 既有 e2e-proposal-quote 报价行（P1/P2/P3）与页面商品（仅 P1）不一致，严格一致性判定下无法通过 | 按 productId 汇总比较，种类数不同即不一致 | 修正各场景页面商品集合后通过 |
| 2026-11-25 | 楼层改名与参考图保存改为按列定点更新（`updateName`/`updateReferenceImages`），不再整行 `updateById` | 两条写路径都是读整行→改单字段→整行写回，并发交错时后写者用旧快照覆盖先写者的列；反向验证（临时改回整行写）两个并发用例确定性失败 | 沿用 `OfficeDesignProjectMapper.updateRequirements` 先例；项目级改名/参考图同类风险记为后续观察项 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-02 | 本分支；JDK 21；本机 Chrome | `mvn -f backend/pom.xml test` | 594 项，0 失败、0 错误、27 跳过 | 跳过为数据库门控；无真实 PostgreSQL 验收 |
| 2026-12-02 | 本分支生产构建；模拟 API | `pnpm build`；`pnpm e2e:floor-references`；`pnpm e2e:project-floors`；`pnpm e2e:space-review`；`pnpm e2e:single-space`；`pnpm e2e:workflows`；`MOCK_API=1 pnpm e2e:smoke` | 全部通过；覆盖单列/动态高度/悬停预览/多图滚动及项目树、空间树长文本布局 | 全部为 UI mock；真实后端与业务验收未执行；构建有既有警告 |
| 2026-11-25 | 工作区 | `mvn -f backend/pom.xml test` | 通过：373 运行 / 0 失败 / 9 跳过；含新增 `OfficeProjectServiceTest` 楼层参考图 9 用例（替换/清空/未知楼层/跨项目/null 请求/非法地址/超 10 张/名称超长/EDIT 鉴权，定向运行 31 项通过）与 `OfficeProjectControllerTest` PUT 端点用例（定向 3 项通过） | 9 项跳过为 Postgres 门控测试（无 RSDP_TEST_POSTGRES_URL） |
| 2026-11-25 | 工作区 | `pnpm build`（frontend） | 通过（13.2s） | - |
| 2026-11-25 | 工作区 | `pnpm e2e:proposal-quote` | 通过：完整报价、部分缺价、全部缺价、无确认报价、快照与页面商品不一致五场景 | UI 为模拟 API |
| 2026-11-25 | 工作区 | `pnpm e2e:floor-references`（新增脚本） | 通过：上传保存恢复、乱序防覆盖、失败提示、只读禁用、工具栏弹层五场景 | UI 为模拟 API |
| 2026-11-25 | 工作区 | `MOCK_API=1 pnpm e2e:smoke` | 通过 | UI 为模拟 API |
| 2026-11-25 | 工作区 | `pnpm e2e:workflows` | 通过 | UI 为模拟 API |
| 2026-11-25 | 工作区 | `git diff --check` | 通过（仅 LF/CRLF 提示） | - |
| 2026-11-25 | 工作区 | `mvn -f backend/pom.xml test` | 通过：433 运行 / 0 失败 / 11 跳过；新增保存回归 4 用例（连续参考图编辑重读、连续改名+交错编辑重读、并发改名与参考图保留、按列写契约）与 `OfficeFloorSavePostgresTest` 交错读写集成测试；反向验证：临时改回整行 `updateById` 后并发与契约两用例确定性失败，恢复后全绿 | 11 项跳过为 Postgres 门控测试（无 RSDP_TEST_POSTGRES_URL），含新增 `OfficeFloorSavePostgresTest` 未真实执行 |

## 交付与下一步

- 后端：`20261124_office_floor_reference_images.sql` 迁移、`OfficeDesignFloor.referenceImages`、`PUT /api/v1/office/projects/{projectId}/floors/{floorId}/references`、`OfficeFloorDto.referenceImages`。
- 前端：`useWorkspaceApi.updateFloorReferences`、`ProjectReferenceImagesEditor` 可配置化（heading/listMode/disabled）、项目总览页楼层参考图编辑器（权限门控 + 乱序防护）、画布工具栏参考图弹层、方案页最终报价展示。
- 测试：`OfficeProjectServiceTest`/`OfficeProjectControllerTest` 新增用例；`e2e-floor-references.mjs`（注册 `pnpm e2e:floor-references`）；`e2e-proposal-quote.mjs` 修正数据并新增一致性场景。
- 保存回归（2026-11-25 补充）：`OfficeDesignFloorMapper.updateName`/`updateReferenceImages` 按列定点更新替代整行写；`OfficeProjectServiceTest` 新增连续编辑重读、并发保留、按列写契约 4 用例；`OfficeFloorSavePostgresTest`（RSDP_TEST_POSTGRES_URL 门控）固化真实数据库交错读写两列保留。
- 下一步：真实后端 + 数据库的楼层参考图读写联调（含 `OfficeFloorSavePostgresTest` 实际执行）；认证开启下只读成员的真实链路验收；报价与正式方案快照的失效联动仍属 QUOTE-001 待办。项目级参考图后续移除见 [PROJECT-006](PROJECT-006-fixed-project-reference-cover.md)，不再属于本任务待办。

## 2026-12-07 PR #62 合并复核

- [PR #62](https://github.com/Chen-Minghuan/rsdp-office/pull/62) 的 `c2f23ea5` 与主分支 `7c73b43c` 整合，仅进度文档冲突，保留双方记录并恢复相邻记录的空行。
- 评审阶段已在同一整合代码上实际执行 `corepack pnpm build`、`corepack pnpm test:product-image-preview`、`corepack pnpm e2e:floor-references`、`corepack pnpm e2e:project-floors` 和 `corepack pnpm e2e:product-scheme`，均通过。
- 浏览器使用 `PLAYWRIGHT_EXECUTABLE_PATH` 指定本机 Chrome；API 和图片均模拟，未执行真实后端、真实触摸设备验收、Java/CAD 测试或部署。文档相对链接及差异检查通过。

合并阶段主分支更新到 `a62e01b7`，已保留其中的通道与轮廓编辑提交，与本 PR 一并复跑构建及上述四项测试（预览定位单测、楼层参考图、项目楼层、产品选型模拟 UI），均通过。原有未提交修改单独备份保留，未重启本机服务。


## 2026-12-10 PR #82 合并与项目图片保存竞态修复

交付：[PR #86](https://github.com/Chen-Minghuan/rsdp-office/pull/86)（原修复提交 `a5b33b96`）。

2026-12-14 合并适配：[PROJECT-006 固定封面](PROJECT-006-fixed-project-reference-cover.md) 已移除项目级图片编辑与保存。合并保留项目设置重复提交保护，验证移至 `e2e:project-floors`。以下项目图片验证为历史记录，楼层参考图继续使用 `e2e:floor-references`。

- PR #82 已合并到远端 main（`70310ae1`）：项目图片限制 1 张，楼层参考图保留 10 张；上传期间拦截保存，存量多图可选择保留。
- 项目编辑弹窗保存期间将图片编辑器设为禁用，替换、删除与保留入口关闭；提交处理加重复调用保护。校验、差异判断及图片提交使用同一份保存前副本，改名请求等待期间不能混入新图。
- 新增模拟 UI 断言：延迟改名期间图片不可编辑且不重复提交；改名失败保留新图草稿并恢复编辑，重试保存并重新打开仍为新图。
- 验证：`corepack pnpm build`、`corepack pnpm e2e:project-images`、`corepack pnpm e2e:space-review-race`、`corepack pnpm e2e:space-review`、`corepack pnpm e2e:workflows`、`MOCK_API=1 corepack pnpm e2e:smoke`、消息格式单测和 `git diff --check` 均通过；使用本机 Chrome 和模拟 API。真实后端联调、业务验收及部署未执行；此次修复未改 Java/CAD，未运行对应测试。
