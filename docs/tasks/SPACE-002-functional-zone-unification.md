# SPACE-002 功能分区统一

## 需求

- 空间编辑画布顶部「自定义分类」改名「功能分区」，移除「沿用原分类」选项。
- 功能分区固定五类：办公区、会议区、接待区、后勤区、其他区；用户可在项目级新增自定义功能分区，五类不可删除、不可重名。
- 图纸上传识别完成后由大模型给每个空间匹配五个功能分区之一；调用失败、超时、无返回或返回非法值时统一归「其他区」，不阻塞识别流程。
- 同一图纸重新识别时，可唯一对应的空间保留手动设置的功能分区。其他空间使用本次识别结果，未识别出功能分区时默认归「其他区」。
- 图二房间信息显示功能分区；图三不显示项目级功能分区管理面板，楼层下按功能分区树状分组（新增自定义功能分区空分组也展示），每层「＋ 新增功能分区」与「＋ 新增空间」并排、每个功能分区下可直接新增空间，自定义功能分区可原地改名（重名提示），空间行保留所属功能分区下拉；功能分区删除保留在图一管理分类和房间设置。
- 图四全案清单标题「空间分组」改「功能分区」，直接按空间功能分区分组，空间仍按楼层展示。
- 旧 9 类展示分类、旧自定义分类与旧楼层分区数据先保留，后续列映射表确认后迁移。

## 实现

- 新内置功能分区编码 `FUNC:OFFICE / FUNC:MEETING / FUNC:RECEPTION / FUNC:LOGISTICS / FUNC:OTHER`；旧 `CUSTOM:名称` 自定义编码保留。功能分区只做展示，不写回标准用途 `zoneType`。
- 新增 `SpaceFunctionalZoneClassifier`：图纸识别落库前批量调用文本模型返回五类之一；失败、超时、格式不合法或未返回统一落 `FUNC:OTHER`，并在识别房间响应/结构化房间表带出 `functionalZone`。
- 新增迁移：`20261221_floor_plan_room_functional_zone.sql`、`20261221_office_project_space_functional_zone.sql`。
- 后端项目级自定义功能分区新增/删除校验内置五类重名；删除时把结构空间中的该自定义功能分区回退为其他区。
- 图三编辑器不显示项目级功能分区面板：每层按空间功能分区显示树状分组（内置分区有空间才显示，项目级可用自定义功能分区即使还没有空间也显示；分组行仅折叠箭头、功能分区文案、名称和色点），顺序与图四共用 `functionalZoneOrder`；自定义功能分区分组名可原地改名（与内置五类或已有自定义重名时提示「请换个名字」并恢复原名，合法改名同步房间表、空间结构、最新画布和项目规则），内置分区名称只读；每个功能分区分组内都有「＋ 新增空间」直接归属该功能分区，空间行保留下拉修改功能分区、改名和删除，楼层底部保留「＋ 新增功能分区」与「＋ 新增空间」并排，新空间默认其他区；功能分区删除保留在图一管理分类与房间设置。
- 后端新增 `POST /api/v1/office/projects/{projectId}/space-categories/rename`：校验内置/已存在重名，在项目锁和楼层锁内同步空间树、识别房间表和最新画布。受影响的画布追加修订并轮换令牌，旧分类名标为停用。
- 文档手画空间继承目标结构空间的功能分区，写入当前分区编码和代次。
- 文档 AI 解析逻辑保持不变；`mergeParsedDraft` 按 AI 解析出的功能分区名称自动建自定义功能分区（`CUSTOM:<原名称>`，过长截断 40 字），名称正好是内置五类时沿用内置分区，未分区空间归其他区；解析时把自定义分区暂存到预览草稿，点击保存时把项目自定义分区和空间结构提交到同一个事务。
- 图四按空间功能分区固定顺序分组（办公区、会议区、接待区、后勤区、自定义、其他区），空分组隐藏，空间仍按楼层。

## 验证

- `node scripts/test-space-categories.mjs`、`node scripts/test-space-structure.mjs`、`node scripts/test-proposal-zone-grouping.mjs`：通过。
- `pnpm build`：通过。
- `e2e-space-settings`（房间设置与功能分区管理）、`e2e-functional-zones`（识别功能分区、图一/图二、手动不被覆盖、图一新增与内置/自定义重名提示、图三新增功能分区空分组展示、分区下直接新增空间、自定义功能分区改名与内置/已存在重名提示、下拉移动、新建空间默认其他区）、`e2e-proposal-zone-groups`（图四分组）、`e2e-space-structure`（弹窗交互与分组、解析合并、手画继承功能分区、颜色与权限）、`e2e-space-dialog-interaction`（新增空间聚焦全选、两次 Enter 保存）：通过（模拟 API）；`e2e-space-structure` 的 `screenshots/space-structure/dialog-default.png` 截图已核对。
- 后端定向：`SpaceFunctionalZoneClassifierTest`、`SpaceStructureServiceTest`、`FloorPlanProgressPersistenceTest`、`FloorPlanJobServiceTest`、`SpaceTemplateServiceTest`、`OfficeProjectServiceTest` 通过（前几项为改动前一轮）；本轮新增 `SpaceStructurePostgresTest#renameProjectCategoryUpdatesRulesSpacesAndCanvases` 在本地隔离 schema 通过，`mvn test-compile` 通过。
- 已核查并修复本地 test3 测试数据：1F 是 11:50 旧后端识别，`floor_plan_room.functional_zone` 为空，结构和画布按默认落 `FUNC:OTHER`；已按房间名称/用途回填 1F 五类功能分区并同步到 `floor_plan_room`、`office_project_space` 与最新画布 `displayCategory`；2F「总经办一」模型房间表原为办公区，画布手动值曾为后勤区，已按示例校正为办公区。代码层面旧识别结果仍不回填，后续旧项目需要重新识别或做数据回填。
- 未执行：真实大模型调用、真实 PostgreSQL 迁移、真实前后端联调、人工业务验收。

## PR #129 合并评审修复

- 编辑旧项目时保留旧楼层分区的 ID、空间绑定和未修改的功能分区。旧客户端提交平铺空间且未提交或删除原分区时，后端保留原绑定。
- 项目级分区改名提交新的画布修订。旧标签页提交过期令牌会收到 409，旧分区名称保留停用记录。
- 空间树分配到重建的同名分区和按文档手画都保存当前代次。重新识别按同一图纸的唯一空间标识或唯一原始轮廓继承手动分区。
- AI 解析出的分区可在预览中使用。关闭弹窗直接丢弃，保存时通过 `newFunctionalZoneNames` 与空间结构在同一事务中提交。

前端构建、功能分区与空间结构纯函数测试通过。模拟 UI 通过 `e2e:functional-zones`、`e2e:space-structure`、`e2e:space-dialog-interaction` 和 `e2e:proposal-zone-groups`，覆盖取消 AI 预览、保存旧分区、按重建分区手画和分区改名。Java 全量测试在隔离 PostgreSQL 上运行 1,071 项，0 失败，0 错误，7 项跳过。最终 Java 定向回归 29 项全部通过，其中 12 项为空间结构 PostgreSQL 集成测试。

`e2e:workflows` 等待核对画布超时，`e2e:overwrite-recognition` 未等到覆盖结果，`MOCK_API=1 e2e:smoke` 停在旧引导文案断言，三处均在合并后修复前的同一基线复现。未进行真实 AI 调用、CAD 样本或人工验收。

### 同步远程主线后的验证

合入远程主线 `53c5d9c8` 时保留楼层规划、识别覆盖保护和相关数据库迁移。前端构建、分区相关纯函数测试、功能分区、空间结构、弹窗交互、全案清单、多边形标注、决策卡和覆盖识别模拟回归通过。Java 全量测试在隔离 PostgreSQL 上运行 1,107 项，0 失败，0 错误，7 项跳过。模拟冒烟仍停在旧版画布快捷键提示的文本断言。

主工作流脚本补上空间问答入口操作，并按当前默认布局模式显式切换到手动布局。`e2e:workflows` 重跑通过。

### 主分支整合补充验证

- 空间结构提交拒绝停用分区，与同批预览新增分区一起回滚。画布同步到空间树时复用停用和代次过滤，避免旧画布中的历史值恢复到空间树。
- 同一识别的唯一 ID 可继承手动分区。重新识别须匹配同一图纸页和唯一原始轮廓，坐标方向不同或新识别复用旧 ID 时保留识别结果。
- 前端构建、`test:space-categories`、`test:space-structure`、`test:proposal-zone-grouping` 通过。模拟 API 回归通过 `e2e:functional-zones`、`e2e:space-structure`、`e2e:space-dialog-interaction`、`e2e:overwrite-recognition`、`e2e:proposal-zone-groups`、`e2e:space-rotate-handle` 和 `e2e:workflows`。
- Java 全量在隔离 PostgreSQL 运行 1,110 项。需求摘要并发测试首次失败，自动重试通过。空间结构 PostgreSQL 和需求摘要定向复测 27 项通过。
