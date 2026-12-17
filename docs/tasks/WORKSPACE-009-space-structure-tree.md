# WORKSPACE-009 空间结构树编辑与文档 AI 解析

状态：已编码待验证
更新日期：2026-12-17
负责人：杨雄健
基线/交付版本：`main` 合并 PR #107（`493489ef`），修复分支 `codex/fix-pr107-space-structure`
关联：产品需求「分层上传、识别与空间确认」；数据契约见 `docs/architecture.md`；复用 WORKSPACE-007 的文档解析与 AI 结构化输出经验

## 目标与验收

触发：在项目左侧「空间结构树」点击铅笔按钮打开「编辑项目与楼层」弹窗，上传空间文档（PDF/DOC/DOCX）点「AI 解析」，预览并编辑树后点击「保存」；或直接手工维护楼层、功能分区、空间。

范围：项目级空间结构（楼层 → 功能分区 → 空间）持久化、文档 AI 解析预览、合并保存、与各楼层画布空间按名称绑定同步、左侧空间结构树颜色展示。方案变体不解析不展示；项目清单「空间分组」继续沿用原有自动分类规则，不在本任务改动。

- [x] 弹窗树：楼层可增删改名；功能分区可增删改名、自定义颜色（新分区自动分配互不相同的颜色）；空间可增删改名、移入/移出功能分区；未分区空间灰点；空间行标签统一为「空间」；楼层与功能分区行支持折叠展开，默认首层及其下功能分区展开显示全部空间，其余楼层默认折叠、展开后其功能分区仍默认折叠；弹窗不再包含项目成员与权限区；当前登录用户均可点铅笔，编辑与保存受权限约束并由后端校验。
- [x] 文档解析：支持 PDF、DOC、DOCX；文字型 PDF/DOC/DOCX 复用现有文本抽取能力；PDF 超过 3 页必须填写页码范围后再解析；扫描/图片型 PDF 将选中页渲染为图片后走通义千问视觉模型转写；解析结果只返回草稿不落库，关闭弹窗不影响正式数据。
- [x] 预览合并：同楼层同名空间/分区/楼层保留已有节点（含 ID、颜色），新名称新增，未涉及的原有内容不动；同楼层重名在保存前校验拦截；AI 无法判断分区归属时不猜测，直接挂楼层下。
- [x] 保存合并：以预览结果为准，现有节点按 ID 原地更新（改名、换分区、改颜色），新楼层自动创建，预览删除的楼层/分区/空间保存时删除；空间移出分区时显式写入 NULL 分区。
- [x] 与画布同步：画布保存成功后由 `SpaceStructureCanvasSynchronizer` 处理同步，结构 GET 只读。文档手画几何以 `structureSpaceId` 明确绑定；`DOCUMENT_MANUAL` 楼层不按同名绑定或补入其他画布空间；其他楼层沿用识别空间自动补入。识别来源空间标记 `DRAWING_RECOGNITION`，树内已绑定空间改名在楼层锁内同步 zone 名称（仅名称，不改几何与确认）。
- [x] 楼层模式与手画状态：`office_design_floor.space_mode` 记录 `UNDECIDED / DOCUMENT_MANUAL / DRAWING_RECOGNITION`；文档结构保存后标记手画模式并禁止该楼层上传图纸（前后端共同拦截），识别成功后标记图纸识别模式。未画名称灰、已画名称黑，右侧保留功能分区色块（未分区手画空间灰色）；点击未画空间进入手画，拖出轮廓后按 ID 绑定并恢复黑色，删除几何后解绑恢复灰色。文档手画楼层只能从工作树选择空间手画，不能上传图纸；想换模式需清空楼层数据后重选。
- [x] 左侧空间结构树：读取项目空间结构展示所有楼层的空间总数；仍只显示「楼层 → 空间」两级、不显示功能分区；空间名称最右侧显示分类色块：已配置功能分区用自定义分区色，未分区的已识别空间复用右侧「空间用途」色板，未绑定空间灰色；无结构数据时回落当前画布空间并复用同一色板；点击未绑定画布的空间切到该楼层图纸页并高亮该行进入手画，未编辑空间文字使用更淡灰色，已编辑恢复正常深色。楼层行独立展开/收起，默认只展开第一个楼层，折叠操作不切换当前工作楼层；楼层左侧连接横线、最外层竖线和右侧展开箭头均不显示，点击楼层名仍可展开收起。搜索框默认隐藏，点击放大镜展开并聚焦，再次点击清空关键词并关闭搜索。
- [x] 空间颜色对应：有功能分区颜色的空间，左侧树色块、手画/重描预览轮廓、画布空间填充与描边、右侧「识别空间」色块使用同一颜色（按 `structureSpaceId` 或 `canvasZoneId` 绑定）；无树颜色的自由手画空间/普通识别空间沿用「空间用途」配色；轮廓错误保留红色提示。
- [x] 兼容与回归：重写项目设置弹窗后保留项目名称、楼层改名与删除确认（删除在保存后生效），更新既有项目楼层/项目权限/项目小组回归；合并 main 后创建项目提示沿用主线成员权限说明。

## 现状与依赖

- 既有空间只存在于各楼层画布 `office_canvas.objects_json`；本次新增项目级表 `office_project_space_zone`（分区与颜色）与 `office_project_space`（空间与 `canvas_zone_id` 绑定），见 `backend/src/main/resources/db/migrations/20261215_office_project_space_structure.sql`，已登记 `SchemaInitializer` 与 `schema.sql`。
- 复用 `WordRequirementDocumentParser` 抽取 Word；新增 `SpaceStructureDocumentTextExtractor` 负责 PDF 页码与扫描页渲染、`SpaceStructureClient` 负责文生结构与视觉转写，配置前缀 `rsdp.space-structure`（默认沿用 `DASHSCOPE_API_KEY` / `qwen3-vl-plus`）。
- 未验证项：真实通义千问模型解析 PDF/Word/扫描件效果、真实 Java + PostgreSQL 接口端到端联调、真实浏览器人工业务验收；独立 lint/typecheck 未配置；CAD 服务未改动未运行。

## 实施步骤

- [x] 数据库迁移、实体、Mapper、DTO、AI 提示词与配置
- [x] 解析与合并保存服务、画布同步服务、控制器与权限
- [x] 前端草稿合并纯函数、接口与 store、弹窗改造、左侧树颜色展示
- [x] 后端单元测试与前端浏览器模拟回归、相关旧回归修复
- [x] 任务与进度文档更新

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-15 | 弹窗可用前、保存才落库；解析结果只返回预览草稿 | 用户确认：先预览再保存 | 解析接口无副作用，PUT 承担合并与删除 |
| 2026-12-15 | 合并规则：同楼层同名保留，新名新增，原有未涉及不动 | 用户确认 | 前端合并预览与后端保存校验保持一致 |
| 2026-12-15 | 功能分区颜色跟分区走，同分区空间同色；未分区灰色；左侧树不显示功能分区层级 | 用户确认 | 颜色存分区表，空间不单独存色 |
| 2026-12-15 | 项目清单「空间分组」维持原 `categoryFor` 自动分类，不改读本树 | 用户确认 | 仅在左侧树与弹窗展示功能分区 |
| 2026-12-15 | 成员/权限编辑区移出弹窗 | 用户确认 | 弹窗只保留项目名、楼层与空间树、文档解析 |
| 2026-12-15 | 合并 upstream/main（8de56351）后恢复弹窗内主线的项目成员与权限矩阵 | main 新增按项目身份/小组的成员权限体系，移除会导致授权入口丢失 | 弹窗包含空间结构与成员管理两块；仅成员保存时不提交空间结构 PUT；既有项目权限/小组回归按新侧栏与弹窗入口适配 |
| 2026-12-15 | 老项目不预生成初始树；旧画布空间在下一次画布保存或树保存时补入，GET 不隐式写库 | 用户确认；评审后改为写操作触发同步 | 避免只读请求修改数据；极旧画布需下一次保存后进入结构树 |
| 2026-12-15 | 更新空间时显式写 `zone_id` / `canvas_zone_id` 为 NULL | 评审发现 `updateById` 会忽略 null 字段 | 新增 mapper 显式更新方法并补测 |
| 2026-12-15 | 画布改名同步在「项目锁 → 楼层锁」下读取并追加画布 | 评审发现旧快照可能覆盖并发画布保存 | 锁内重新读取最新画布，顺序断言覆盖 |
| 2026-12-15 | 保存限制 50 楼层/层、100 分区/层、500 空间/层；扫描页单次最多 10 页 | 评审发现 PUT 无总量限制、扫描 PDF 串行 OCR 与内存风险 | 超出时在写库/渲染前明确报错 |
| 2026-12-15 | 超过 12 个分区仍自动生成不同颜色 | 内置色板循环不满足逐分区不同色 | 色板用尽后按确定性的 HSV 序列生成并去重 |
| 2026-12-15 | 画布同步独立为 `SpaceStructureCanvasSynchronizer`；弹窗拆为上传面板与树编辑器 | 评审发现核心类/组件职责过多 | 主服务 528→386 行，弹窗 528→183 行，行为由回归兜底 |
| 2026-12-15 | 左侧树色块放空间名最右侧，复用右侧空间用途色板；自定义功能分区色优先，未绑定才显示灰色 | 用户指出左侧全灰且位置/样式不一致 | 新增 `SpaceColorSwatch`，位置、用途色板与自定义颜色均有断言和截图 |
| 2026-12-15 | 左侧树搜索框默认隐藏，点击放大镜展开，关闭清空关键词 | 用户要求与项目需求搜索交互一致 | 开合状态断言已加入空间结构专项与项目楼层回归 |
| 2026-12-15 | 去掉楼层左侧连接横线与右侧展开箭头，保留点击楼层名折叠展开 | 用户要求精简楼层行视觉 | 专项断言无连接线伪元素、无箭头元素，折叠行为回归通过 |
| 2026-12-15 | 楼层行独立展开/收起，默认首层展开；移除最外层竖线 | 用户要求折叠不切换工作楼层 | 同时展开多个楼层时保持当前楼层不变；无匹配搜索显示全局空提示 |
| 2026-12-15 | 楼层显式记录 `space_mode`；文档手画与图纸识别分开，文档空间按 `structureSpaceId` 绑定 | 用户确认每层独立选模式，文档楼层禁止上传图纸 | 新增 `SpaceFloorModeService` 与上传拦截；未画灰、画完黑且保留分区色块；不再按同名绑定文档空间 |
| 2026-12-16 | 再次按用户要求将项目设置弹窗内「项目成员与权限」整块移除，仅保留项目与空间结构 | 用户确认删除成员权限区；保留创建项目成员选择、`ProjectMemberEditor`、store 与后端成员接口 | 已有项目当前无前端成员/权限编辑入口；权限/小组回归改为校验弹窗不再包含成员区 |
| 2026-12-16 | 楼层与功能分区增加折叠按钮；默认展开首层及其分区，其余楼层折叠，展开非首层后其分区默认折叠；收起隐藏空间行及其标签/色块；全站「空间/房间」改为「空间」 | 用户确认折叠规则与全站改名 | 折叠只影响展示不改数据；新增楼层/分区自动展开；首层新增分区与 AI 解析新增首层分区默认展开 |
| 2026-12-16 | 未编辑空间只把灰色文字调得更淡；点击未编辑空间时左侧行高亮并进入原有画框；不加顶部绘制提示或重复点击重进逻辑；空间树、绘制预览、画布与右侧识别空间颜色一一对应，无树颜色沿用空间用途配色，错误保留红色 | 用户确认，颜色按一一对应规则统一 | 新增 `spaceStructureColors` 共享颜色索引，左侧树复用同一颜色来源；画布与右栏只在有结构映射时覆盖颜色 |
| 2026-12-16 | 组长评审修复：空间改名传播读取完整最新画布并递增版本、保留图纸引用/模式/token；结构保存增加版本校验与显式删除列表，楼层增删改同步递增版本；需求按原始行局部更新并区分数值与列表编号；参考图两入口共享队列、基于最新列表合入新增/删除；清空楼层数据解除结构绑定并恢复 `UNDECIDED` | 组长 5 条评审意见（前两条影响已保存数据，需严格修复） | 新增 `20261216_space_structure_revision.sql`；旧表单保存返回 409 提示刷新；清空楼层后可重新上传图纸或选择文档手画 |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-15 | 工作区，Java 后端（楼层模式实现后复测） | `mvn -f backend/pom.xml test` | 885 项通过，0 失败，0 错误，81 项跳过（含模式标记、上传拦截、按 ID 绑定、手画不按同名绑定） | 真实 AI 与真实接口联调 |
| 2026-12-15 | 工作区，本地 PostgreSQL 容器 | 在 `begin; ... rollback;` 事务中执行新迁移 SQL | 空间结构表 CREATE 成功；楼层模式 ALTER 成功，识别楼层回填 UPDATE 7、文档楼层 UPDATE 0，随后回滚 | 未启动真实后端做接口联调 |
| 2026-12-15 | 工作区，本地 PostgreSQL 容器 | 在 `begin; ... rollback;` 事务中执行新迁移 SQL | CREATE TABLE/INDEX 全部成功并回滚，无脏数据 | 未启动真实后端做接口联调 |
| 2026-12-15 | 工作区，前端 | `pnpm build` | 生产构建通过 | 无独立 lint/typecheck |
| 2026-12-15 | 纯函数 | `node scripts/test-space-structure.mjs` | 合并、校验、保存负载、左侧树颜色/计数断言通过 | — |
| 2026-12-15 | 生产构建 + 模拟 API | `node scripts/e2e-space-structure.mjs`、`node scripts/e2e-space-review.mjs` | 铅笔入口、PDF 页码、AI 解析预览合并、改名/改色/移分区、保存新建楼层、左侧树颜色、只读权限、画布未保存不刷新/保存后刷新通过；色块位于名称最右侧；文档手画楼层禁传图纸，手画绑定后名称恢复黑色且保留分区色块，通用画区回归通过；`hand-drawn.png` 截图已核对 | 真实后端与真实模型 |
| 2026-12-15 | 生产构建 + 模拟 API | `e2e-project-floors`、`e2e-project-permissions`、`e2e-project-refresh`、`e2e-workspace-isolation`、`e2e-sidebar-collapse` | 均通过 | — |
| 2026-12-15 | 当前生产构建独立预览（`BASE_URL=http://127.0.0.1:4599`） | `node scripts/e2e-workflows.mjs` | 主工作流模拟回归通过 | 真实后端 |
| 2026-12-16 | 工作区，前端 | `pnpm build` | 生产构建通过 | 无独立 lint/typecheck |
| 2026-12-16 | 纯函数 + 生产构建 + 模拟 API | `node scripts/test-space-structure.mjs`、`node scripts/e2e-space-structure.mjs` | 弹窗成员权限区不存在、空间改名、楼层与分区默认折叠/展开、分区折叠隐藏空间行与标签/色块、AI 解析新增非首层折叠与首层分区展开通过；`dialog-default.png` 截图已核对 | 真实后端与真实模型 |
| 2026-12-16 | 生产构建 + 模拟 API | `node scripts/e2e-project-floors.mjs`、`node scripts/e2e-project-permissions.mjs`；独立端口 `BASE_URL=http://127.0.0.1:46123 node scripts/e2e-project-teams.mjs` | 均通过（权限/小组脚本已适配弹窗移除成员区） | 真实后端 |
| 2026-12-16 | 纯函数 + 生产构建 + 模拟 API | `node scripts/test-space-structure.mjs`、`node scripts/e2e-space-structure.mjs`、`node scripts/e2e-space-review.mjs`、`node scripts/e2e-drawing-entry.mjs`、`node scripts/e2e-project-floors.mjs` | 颜色索引单测、未编辑文字更淡、点击未编辑行高亮、绘制预览/画布/右侧色块与树颜色一致、错误红色与无结构用途配色保留均通过；`hand-drawn.png` 截图已核对 | 真实后端与真实模型 |
| 2026-12-16 | 工作区，Java 后端（组长评审修复后全量） | `mvn -f backend/pom.xml test` | 995 项通过，0 失败，0 错误，125 项跳过（含画布改名保留完整字段与版本、结构版本冲突拒绝、显式删除保留遗漏节点、楼层增删改递增版本、清空楼层解除绑定与模式恢复） | 环境变量门控的 PostgreSQL 联调未执行 |
| 2026-12-16 | 纯函数 + 生产构建 + 模拟 API | `node scripts/test-requirement-search.mjs`、`node scripts/e2e-requirements-entry.mjs`、`node scripts/e2e-space-structure.mjs`、`node scripts/e2e-floor-references.mjs`、`node scripts/e2e-project-floors.mjs`、`node scripts/test-space-structure.mjs` | 需求小数行首 `1.2 米` 保留与局部更新、结构版本/删除列表负载、参考图跨入口上传与删除并发不覆盖、楼层/空间结构回归全部通过 | 真实后端联调 |

## 交付与下一步

- 后端：`db/migrations/20261215_office_project_space_structure.sql`、`db/migrations/20261215_floor_space_mode.sql`、`schema.sql`、`SchemaInitializer`、`application.yml`、`SpaceStructureProperties`、`RestTemplateConfig`、`SpaceStructureDocumentTextExtractor`、`SpaceStructureClient`、`SpaceStructureParseService`、`SpaceStructureService`、`SpaceStructureCanvasSynchronizer`、`SpaceFloorModeService`、`OfficeProjectSpaceStructureController`、`FloorPlanController`、实体/Mapper/DTO/提示词。
- 前端：`types/workspace.ts`、`types/office.ts`、`useWorkspaceApi.ts`、`stores/workspace.ts`、`stores/office.ts`、`utils/spaceStructureDraft.ts`、`ProjectSettingsDialog.vue`、`SpaceStructureUploadPanel.vue`、`SpaceStructureTreeEditor.vue`、`SpatialStructureSection.vue`、`ProjectDrawingRecognition.vue`、`OfficeCanvas/SpaceReview.vue`、创建项目权限提示文案；新增 `test-space-structure.mjs`、`e2e-space-structure.mjs`。
- 下一步：配置真实 `DASHSCOPE_API_KEY` 后用真实 PDF/Word/扫描 PDF 做端到端验收，并评估真实后端 + PostgreSQL 的保存/同步性能与重名冲突体验。

## 2026-12-17 PR #107 合并后修复

基线为主线合并提交 `493489ef`。修复画布和空间树的双向并发改名、楼层锁顺序、结构删除和同名替换、重启后的模式回填，以及右栏颜色和受影响的回归。

验收覆盖旧画布和旧结构请求返回 409、交错写入不发生死锁、已绑定节点通过画布删除流程安全处理、未绑定节点同次删除与更名、已重置楼层重复启动仍为未选择。分别记录隔离 PostgreSQL 与模拟浏览器结果。

### 修复后的行为

- 结构保存先取得项目锁和按 ID 排序的楼层锁，再校验修订和写库。树内改名更新完整画布、轮换旧令牌并保留空间复核凭据。画布保存改变树中的名称、节点、绑定或模式时递增项目结构修订。
- 已绑定的单个空间通过画布现有删除事务处理几何和关联选品，解绑后可删除树节点。显式删除及临时名称都在同一事务内处理，支持合法的同名替换或互换。移动分区保留同一楼层和空间 ID。
- 清空后保留楼层的 `UNDECIDED`。只有首次添加模式列才回填旧楼层，识别判定读取最新画布。
- 右侧空间列表显示已有空间树映射的颜色。项目成员与权限管理使用独立入口，沿用已有授权。

### 本轮验证

- 隔离 PostgreSQL 16 上执行 `mvn -o -f backend/pom.xml -Djava.awt.headless=true test`，按本机 JVM 配置显式加载 Byte Buddy 代理，999 项通过，0 失败、0 错误、0 跳过。真实 Spring/MyBatis/PostgreSQL 专项覆盖同一楼层并发、旧画布令牌、绑定删除与同名替换、重复执行模式迁移。另用最小旧库表验证首次回填、历史画布与最新画布区分、重置后重复迁移。
- 前端 `pnpm build`、空间结构和需求搜索纯函数测试通过。空间结构、项目楼层、项目权限、需求录入、楼层参考图、空间批量删除模拟 UI 通过。空间结构专项覆盖画布即时刷新、右侧色块和绑定删除禁用，项目权限专项覆盖独立入口、授权写入和仅可邀请成员。
- 主工作流与模拟冒烟均在与 `main` 基线相同的旧控件断言处停下，分别为「进入家具排版 →」和「选择 / 缩放」。房间编辑专项在修复前后的「当前空间待复核确认」提示处均超时。真实通义千问、生产账号权限、人工业务验收及 CAD 未执行。
- 同步主线 `1ce715ac` 后复跑前端生产构建、空间结构、项目权限、项目楼层和空间批量删除模拟回归，均通过。手动家具扩展与混合排版纯函数通过。职员桌成组浏览器专项在修复前后均于 768px 弹层边界断言超时。
