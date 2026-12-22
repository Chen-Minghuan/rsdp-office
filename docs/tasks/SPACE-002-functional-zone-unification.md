# SPACE-002 功能分区统一

## 需求

- 空间编辑画布顶部「自定义分类」改名「功能分区」，移除「沿用原分类」选项。
- 功能分区固定五类：办公区、会议区、接待区、后勤区、其他区；用户可在项目级新增自定义功能分区，五类不可删除、不可重名。
- 图纸上传识别完成后由大模型给每个空间匹配五个功能分区之一；调用失败、超时、无返回或返回非法值时统一归「其他区」，不阻塞识别流程。
- 用户手动改过的功能分区以手动为准，后续自动识别不覆盖；手动画新空间或未识别出功能分区默认归「其他区」。
- 图二房间信息显示功能分区；图三不显示项目级功能分区管理面板，楼层下按功能分区树状分组（新增自定义功能分区空分组也展示），每层「＋ 新增功能分区」与「＋ 新增空间」并排、每个功能分区下可直接新增空间，自定义功能分区可原地改名（重名提示），空间行保留所属功能分区下拉；功能分区删除保留在图一管理分类和房间设置。
- 图四全案清单标题「空间分组」改「功能分区」，直接按空间功能分区分组，空间仍按楼层展示。
- 旧 9 类展示分类、旧自定义分类与旧楼层分区数据先保留，后续列映射表确认后迁移。

## 实现

- 新内置功能分区编码 `FUNC:OFFICE / FUNC:MEETING / FUNC:RECEPTION / FUNC:LOGISTICS / FUNC:OTHER`；旧 `CUSTOM:名称` 自定义编码保留。功能分区只做展示，不写回标准用途 `zoneType`。
- 新增 `SpaceFunctionalZoneClassifier`：图纸识别落库前批量调用文本模型返回五类之一；失败、超时、格式不合法或未返回统一落 `FUNC:OTHER`，并在识别房间响应/结构化房间表带出 `functionalZone`。
- 新增迁移：`20261221_floor_plan_room_functional_zone.sql`、`20261221_office_project_space_functional_zone.sql`。
- 后端项目级自定义功能分区新增/删除校验内置五类重名；删除时把结构空间中的该自定义功能分区回退为其他区。
- 图三编辑器不显示项目级功能分区面板：每层按空间功能分区显示树状分组（内置分区有空间才显示，项目级可用自定义功能分区即使还没有空间也显示；分组行仅折叠箭头、功能分区文案、名称和色点），顺序与图四共用 `functionalZoneOrder`；自定义功能分区分组名可原地改名（与内置五类或已有自定义重名时提示「请换个名字」并恢复原名，合法改名同步房间表、空间结构、最新画布和项目规则），内置分区名称只读；每个功能分区分组内都有「＋ 新增空间」直接归属该功能分区，空间行保留下拉修改功能分区、改名和删除，楼层底部保留「＋ 新增功能分区」与「＋ 新增空间」并排，新空间默认其他区；功能分区删除保留在图一管理分类与房间设置。
- 后端新增 `POST /api/v1/office/projects/{projectId}/space-categories/rename`：校验内置/已存在重名，原规则行改名保留代次，`office_project_space.functional_zone`、对应历史 `floor_plan_room.functional_zone` 和项目最新画布 `displayCategory` 同步为新 `CUSTOM:` 编码，保留自定义颜色。
- 文档手画空间继承目标结构空间的功能分区（`addDrawnZone` 写入对应 `displayCategory`），不再固定落其他区导致画布与空间树颜色、分类不一致。
- 文档 AI 解析逻辑保持不变；`mergeParsedDraft` 按 AI 解析出的功能分区名称自动建自定义功能分区（`CUSTOM:<原名称>`，过长截断 40 字），名称正好是内置五类时沿用内置分区，未分区空间归其他区；解析结果中的新分区仅进入预览草稿，点击保存后随空间结构在同一事务创建。
- 图四按空间功能分区固定顺序分组（办公区、会议区、接待区、后勤区、自定义、其他区），空分组隐藏，空间仍按楼层。

## 验证

- `node scripts/test-space-categories.mjs`、`node scripts/test-space-structure.mjs`、`node scripts/test-proposal-zone-grouping.mjs`：通过。
- `pnpm build`：通过。
- `e2e-space-settings`（房间设置与功能分区管理）、`e2e-functional-zones`（识别功能分区、图一/图二、手动不被覆盖、图一新增与内置/自定义重名提示、图三新增功能分区空分组展示、分区下直接新增空间、自定义功能分区改名与内置/已存在重名提示、下拉移动、新建空间默认其他区）、`e2e-proposal-zone-groups`（图四分组）、`e2e-space-structure`（弹窗交互与分组、解析合并、手画继承功能分区、颜色与权限）、`e2e-space-dialog-interaction`（新增空间聚焦全选、两次 Enter 保存）：通过（模拟 API）；`e2e-space-structure` 的 `screenshots/space-structure/dialog-default.png` 截图已核对。
- 后端定向：`SpaceFunctionalZoneClassifierTest`、`SpaceStructureServiceTest`、`FloorPlanProgressPersistenceTest`、`FloorPlanJobServiceTest`、`SpaceTemplateServiceTest`、`OfficeProjectServiceTest` 通过（前几项为改动前一轮）；本轮新增 `SpaceStructurePostgresTest#renameProjectCategoryUpdatesRulesSpacesAndCanvases` 在本地隔离 schema 通过，`mvn test-compile` 通过。
- 已核查并修复本地 test3 测试数据：1F 是 11:50 旧后端识别，`floor_plan_room.functional_zone` 为空，结构和画布按默认落 `FUNC:OTHER`；已按房间名称/用途回填 1F 五类功能分区并同步到 `floor_plan_room`、`office_project_space` 与最新画布 `displayCategory`；2F「总经办一」模型房间表原为办公区，画布手动值曾为后勤区，已按示例校正为办公区。代码层面旧识别结果仍不回填，后续旧项目需要重新识别或做数据回填。
- 未执行：真实大模型调用、真实 PostgreSQL 迁移、真实前后端联调、人工业务验收。


## 2026-12-22 PR #129 复审修复

- 既有楼层分区 ID、颜色和房间绑定随草稿往返。旧的扁平保存请求也保留未显式删除的原分区关联。项目级功能分区与旧楼层分区分别持久化，待映射确认后再迁移。
- 项目功能分区改名按项目和楼层锁读取最新画布，追加新修订并轮换方案令牌。旧名称保留归档标记，旧画布和历史引用不会重新创建原分区。
- 已绑定房间换分区时，画布写入当前有效分区及其代次。手绘绑定房间从空间结构读取同一代次。
- 手动分区仅按同一识别中的稳定房间 ID 或同图同页上唯一的源轮廓继承。同名但位置不同的空间保留各自识别值。
- AI 解析预览无写入副作用。分区名称、楼层和房间随空间结构的版本校验一并提交，失败回滚。

前端生产构建、`test:space-structure`、`test:space-categories`、`test:proposal-zone-grouping` 通过。模拟 API 下，`e2e:space-structure`、`e2e:functional-zones`、`e2e:space-dialog-interaction`、`e2e:proposal-zone-groups` 和 `e2e:overwrite-recognition` 通过。隔离 PostgreSQL 的 Java 全量测试 1,108 项通过，包含旧分区保留、同修订旧画布拒写、重建分区代次同步和失败保存回滚。真实模型调用、CAD 和人工业务验收未执行。
