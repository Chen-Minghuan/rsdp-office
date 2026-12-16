# FLOW-004 空间复核确认门禁与一键复核

> 2026-12-16 起，单房间入场采用当前空间复核，跨房间重叠改为提示。当前行为见 [FLOW-009](FLOW-009-room-editing-regressions.md)。

状态：已实现并通过专项验证（2026-12-02 起边界重叠升级为阻断项）
更新日期：2026-12-14
依据：用户最新要求——空间识别后必须确认复核才可以进入家具排版；提供一键复核按钮；单个复核已实现（FLOW-001）；复核确认后的状态显示与「可用」统一；2026-12-02：边界重叠从提示升级为阻断——存在跨空间面积重叠的空间不得签发复核确认凭据，亦不得进入家具排版。

本任务取代 FLOW-002 的「复核仅提示、不拦截排版」口径；FLOW-002 的其余结论（未知比例/无效轮廓拦截、不伪造人工确认）继续有效。

## 范围

- **进入排版门禁**：前端 `layoutEntryBlocker`（= 几何可排版 `layoutBlocker` + 全部空间持有 `reviewConfirmation.status === 'CONFIRMED'`），作用于核对页页脚按钮、URL 直达（`canvas.vue` 同步/参数剥离）、`store.enterDesign` / `setCanvasMode` / `advance` 与初始化恢复。后端在 `saveCanvas` 的「总览 → 排版」进入转换上由 `OfficeCanvasReviewPolicy.requireSpacesReviewConfirmed` 强制核验（凭据经 `maintainSpaceReviewConfirmations` 维护后判定，伪造无效）；已在排版模式内的继续保存不受此门禁约束，读取已存排版稿时凭据失效（STALE）降级回总览。
- **几何可排版（`layoutBlocker`）**：包含跨空间边界重叠校验——任一空间与同一楼层其他空间存在面积重叠即视为不可排版，进入排版门禁与复核签发同步拒绝。**容差**：重叠面积 ≤ max(0.01 mm², 较小空间面积 × 1%) 时视为可接受接触（识别精度/取整/墙厚产生的细小重叠带），不阻断复核签发；阈值由前端常量 `CROSS_ZONE_OVERLAP_TOLERANCE_RATIO = 0.01` / `CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2 = 0.01` 与后端同名常量同步定义。共用边/接触等零面积交集视为合法相邻，凹形空间缺口内放另一空间保持允许。
- **一键复核**：新增 `POST /api/v1/office/floors/{floorId}/spaces/review-confirm-all`，服务端基于当前权威画布对全部空间逐签确认凭据（与单个确认同一事务、同一快照/幂等规则）；通过当前几何与跨空间关系校验后，已确认且几何未变的空间才幂等跳过，不满足确认条件（未校准/轮廓无效/边界重叠）的空间逐个列入 `failed` 并附原因（含与哪个空间重叠），不阻塞其他空间；有新增确认或旧凭据失效才追加一个新画布修订。「一键复核（N）」与「生成/查看空间模板」按钮放在右栏「识别空间」列表下方（左模板、右复核），确认后 toast 汇总成功与失败原因；画布页脚保留空间/约束/待复核统计与「进入家具排版」。
- **状态统一**：空间卡片徽标统一为一个复核状态——几何/比例/跨空间边界重叠问题显示「需修正」，服务端凭据 CONFIRMED 显示「可用」，STALE 显示「复核失效」，其余「待复核」；重叠原因以提示行形式保留在卡片上，与徽标同时呈现，便于定位。页脚统计由「N 需复核」改为「N 待复核」。
- 边界重叠空间既不能单个确认复核，也不会被一键复核签发；用户须先在画布上调整轮廓消除面积重叠，再次复核方可通过并进入排版。
- 复核凭据和跨空间重叠门禁用于家具排版及下游正式确认。已校准且单个轮廓有效的草稿可以生成、保存和查看空间模板，模板保留重叠提示。应用模板进入排版前仍需处理重叠并完成空间复核。
- 空间模板对话框支持「点击冒出定位」：点击空间列表行或平面图色块，在点击处冒出「定位到画布编辑」气泡，点气泡即关对话框、画布选中该空间并把视图居中放大到它；整层其他空间保持可见（不进入单空间聚焦模式）。点其他空间直接换气泡目标，点空白处收起（不阻塞二次点选）。仅当空间 ID 仍在当前设计稿中时冒出气泡，历史模板或副本空间不提供定位；尺寸/轮廓修改仍走画布既有编辑链路。
- 排版模式内编辑建筑约束等使凭据 STALE 后，当前会话可继续工作；重新进入排版（含刷新恢复）需重新复核确认。
- 项目清单页（`/proposal`）的"确认空间"按钮失败时，toast 显示具体阻断原因（例如"与「X」边界重叠，请复核"），并提供"前往空间设计处理 →"按钮直接跳转到 `/canvas?floorId=…&zoneId=…`，便于用户回到画布处理问题。

## 验证

| 检查 | 实际结果与范围 |
| --- | --- |
| `mvn -f backend/pom.xml test` | 全量 583 运行 / 0 失败 / 28 跳过（28 项为既有数据库集成跳过）。`OfficeSpaceReviewServiceTest` 累计 14 项：批量确认一次修订逐签、跳过已确认+无法确认逐个列原因、幂等不增修订、严格 base/无空间拒绝、进入排版未确认拒绝与确认后放行、排版内继续保存不受阻但读取降级总览；2026-12-02 新增 5 项：单个复核拒发重叠空间、一键复核把重叠列入 failed 并附"与「X」边界重叠"原因、相邻共用边空间复核通过（零面积交集）、10mm × 3000mm（0.25%）容差内通过、100mm × 3000mm（2.5%）超容差拒绝。`OfficeCanvasReviewPolicy.requireLayoutReady` 的两条既有断言 `overlapAndMissingReviewFlagsAreAdvisoryOnly` / `retainsConcaveFootprintAndAllowsRoomInItsNotch` 保持不变：排版模式内的保存仍允许相邻/凹形缺口相邻，复核签发链路独立拦截。 |
| `pnpm build`（frontend） | 通过；未运行独立 lint/typecheck。 |
| `pnpm e2e:space-review` | 通过；模拟 API。既有：未确认拦截直达地址与页脚按钮（灰化可点击弹引导）、页脚待复核计数、一键复核后徽标统一「可用」并可进入排版、确认后刷新恢复排版、手画空间同样受门禁。2026-12-02 反转：编辑产生跨空间重叠后徽标变「需修正」、`advance` `aria-disabled=true`，撤销后恢复；手画空间场景相互重叠 → 复核签发 mock 仍签发（mock 不识别重叠），但前端几何门禁独立拦截；后续窗标注测试前删除多余手画空间只留一个干净空间；文件末尾"总览列表改名"和"画布名称标签快捷编辑属性"两段因手画空间相互重叠与新规则不兼容，已临时下线（由后续任务在干净场景下重写）。 |
| `MOCK_API=1 pnpm e2e:smoke` | 通过（dev server 3001 + MOCK_API=1）；冒烟流程保持先一键复核再进入排版。 |
| `pnpm e2e:workflows` | 通过（dev server 3001，接口全拦截）。 |
| 差异及文档 | `git diff --check` 通过。 |

适配过程中一并修复的既有失败（均为排版面板/属性面板改版遗留，非本任务引入）：layout-references/reference-layouts/module-selection/multi-furniture/custom-modules/delete-modules 缺 `/api/auth/me` 模拟；reference-layouts 刷新后未重选模块；annotations 底图对照层与「便签」按钮改名；multi-furniture 旋转座椅净空断言停留在 2026-10-26 降级前语义；custom-modules 新建目录模块未显式点「自动」、freshContext 缺 auth 模拟；space-template 三处尺寸编辑仍用已移除的右栏属性面板选择器、「模板需更新」提示条断言（现由对话框「此模板与当前草稿不同」表达）。

e2e 模拟复核确认使用共享助手 `frontend/scripts/helpers/review-confirm-mock.mjs`（跟踪最近一次画布保存的空间、为单个/一键确认请求签发 CONFIRMED 凭据）；种子数据类脚本直接携带 `reviewConfirmation: { status: 'CONFIRMED' }`。模拟接口不维护几何快照比对，STALE 失效链路只由 Java 测试覆盖。

真实数据库链路、多用户并发与真实识别图纸的业务复核验收未执行。


## 2026-12-07 PR #60 合并与旧凭据重验

- 合入底部选品操作区收纳、重叠门禁及方案失败原因，冲突保留现有顶点吸附/编辑回归和双方进度。
- 批量复核在幂等判断前重新校验，重叠旧凭据转 STALE 并逐空间返回原因；仅失效也追加一次修订，重复失败不追加。
- 画布读取把重叠旧凭据投影为 STALE（不写数据库），已存排版稿降级总览；保存时同步使两侧空间失效。共用阶段校验在后端重新检查重叠，覆盖排版进入、选品及方案确认。
- 界面重叠空间显示「需修正」，即使旧凭据仍为 CONFIRMED 也计入待复核，一键复核入口保持可见；失败结果同步清除客户端旧确认状态。
- 在清理后的单空间恢复列表改名、画布标签名称/用途/宽度编辑断言，不再删除原覆盖。UI mock 仍不模拟重叠签发规则，明确只证明前端独立拦截；真实签发和失效由 Java 测试覆盖。
- 专项初次恢复时选用 L 形样本，因其没有矩形宽度输入而超时；改为通过手动画区入口新建无重叠矩形后，原名称/用途/尺寸断言已实际执行通过。
- 最终本地 main（合入并行 PR #62，恢复原有 57 个改动文件）验证：`corepack pnpm build` 通过；`e2e:space-review`、`e2e:catalog-selection`、`e2e:workflows`、`MOCK_API=1 e2e:smoke` 均通过，使用本机 Chrome 与模拟 API。Java 全量 695 项、0 失败、56 跳过；独立合并候选全量 681 项、0 失败、56 跳过，最终相关 Java 专项 27 项全部通过。
- 558 个相关文档相对文件链接与 `git diff --check` 通过。原有 53 个无重叠文件逐字节保留，4 个重叠文件的原增删内容逐项一致；保留 stash 和合并前备份分支。
- 未推送或关闭远程 PR，未执行真实数据库迁移、业务服务重启、真实识别或收费生图；不扩大业务验收。

## 2026-12-07 PR #58 合并与边界修复

- 前后端只比较毫米轮廓，以局部原点计算面积，房间坐标远离图纸原点时仍按同一毫米容差判定。恰好 1% 与超过 1% 分别覆盖，保留 PR #60 的旧凭据重验、失效写回和阶段门禁。
- 重叠空间仍可生成、查看及保存模板草稿。模板展示重叠原因并禁用排版入口。项目清单的待复核列表也显示重叠原因，支持定位对应空间。
- 保留复核状态、旧凭据及两处空间属性编辑的现有回归覆盖；补测大坐标面积与重叠模板。
- 隔离合并候选通过前端构建、空间核对、空间模板、选品、模块推荐、家具多选、楼层切换与模拟冒烟。几何单测 `test:layout-planning`、`test:space-boolean`、`test:obstacle-window` 通过。Java 全量报告 698 项，0 失败，56 跳过。真实数据库、识别图纸及业务联调未执行。

## 2026-12-16 清空空间改为服务端单次事务

- 清空不再由前端逐条调用购物车删除后再本地过滤。新增 `POST /api/v1/office/floors/{floorId}/spaces/{spaceId}/clear-content`，携带 `baseCanvasRevision` 和 `schemeToken`；服务端在楼层写锁内读取权威画布，清掉目标空间家具、附属对象、障碍、布置区、通道、禁放区和设施标注，保留空间几何与其他空间，追加画布修订、作废旧方案确认，并在同一事务内删除该空间全部购物车行。删除或提交失败时画布与购物车一起回滚。
- 前端成功后一次采用服务端返回的画布与已删行，并清空会恢复已删购物车引用的本地撤销；不再提供清空后的画布撤销。失败时本地不预先删除，重新获取画布与购物车后再提示；服务端已提交但响应丢失时刷新出已清空结果并继续原复核。刷新也失败时停用该空间继续操作并提示刷新页面。
- 验证：`pnpm --dir frontend build`、`test-space-review-facilities`、`e2e-space-review-facilities`、`e2e-space-review`、`e2e:workflows`、`MOCK_API=1 e2e:smoke` 通过。专项 UI mocks 覆盖单次清空、显式失败后关闭刷新仍保留两条商品与家具、服务端提交但响应丢失后的权威刷新；不再允许购物车逐条 DELETE。`mvn -f backend/pom.xml test` 共 913 项，0 失败、0 错误、120 项按环境跳过；新增单元测试覆盖清理范围、旧修订/旧令牌/不存在空间不写入。真实 PostgreSQL 回滚用例已添加，但本机未配置 `RSDP_TEST_POSTGRES_URL`，本次跳过；真实数据库事务链与人工验收未执行。

## 2026-12-12 一键复核设施处理

- 一键复核保存画布并合并服务端返回的 `STALE/CONFIRMED` 后再执行新增守卫，避免刚编辑的空间因本地凭据未刷新而漏判。仅拦截 `STALE` 且仍有设施或空间购物车行的空间；未修改带设施、已修改但无设施的空间继续原流程。
- 弹窗逐空间列出家具/产品、门窗/柱/禁放区等建筑约束、布置区、通道、设施标注、附属对象和购物车行数。每项独立提供「撤回」「清空」，有独立忙碌与错误状态；无最近确认快照时禁用撤回。
- 撤回只恢复服务端 `confirmedGeometry` 白名单，立即保存并合并回执，不在客户端伪造 `CONFIRMED`。清空先串行调用现有幂等购物车 DELETE，全部成功后才一次性删除本地设施及空间购物车；失败不改本地、可重试。一次画布撤销可恢复清空前设施与购物车。
- 所有阻断项处理后自动重新调用原一键复核；几何、比例、跨空间重叠及失败汇总仍沿用原逻辑。本次不修改单个复核入口、后端 API 或数据库。

实际验证：

- `pnpm --dir frontend test:space-review-facilities`：4 组场景通过，覆盖阻断条件、全部设施/附属对象/购物车分类、跨空间隔离、无快照不可撤回，以及旧快照缺失字段精确移除和非白名单内容保留。
- `pnpm --dir frontend e2e:space-review-facilities`：通过，覆盖本地 CONFIRMED 经保存回执转 STALE 后才拦截、多空间独立处理、未修改带设施与空设施不弹窗、清空/撤回报存失败可重试、其他空间保留、一次撤销恢复且刷新后服务端购物车仍恢复、旧快照撤回、无快照禁用和最后自动复核。弹窗最大高度为 `70vh`，头尾固定、空间列表超高滚动；480px 高视口下已实际验证鼠标滚轮与底部说明可见。截图位于 `frontend/.tmp/rsdp-space-review-facilities/01-facility-dialog.png` 和 `02-facility-dialog-scrolled.png`。
- `pnpm --dir frontend e2e:space-review`、`pnpm --dir frontend e2e:workflows`、`MOCK_API=1 BASE_URL=http://localhost:3002 pnpm --dir frontend e2e:smoke`：均通过；浏览器用例使用模拟 API。
- `pnpm --dir frontend build`：通过；存在既有重复自动导入、大 chunk 和 Nitro trailing-slash 警告。项目未配置独立 lint/typecheck，未声称执行。
- 生产预览启动后无服务端错误；未登录预览的 `/api/auth/me` 返回 401，设施弹窗交互由上述模拟 API 专项实际验证。
- 未修改 Java/CAD，未执行对应测试；真实数据库、多用户并发和人工业务验收未执行。已提交功能基线为 `0dbb993a`（审查固定点 main `cccddfa6`）；本次审查修复与测试补充尚未提交、推送或部署。

### 2026-12-12 审查复验补充

- 首次复跑 `pnpm --dir frontend test:space-review-facilities` 时，购物车分类文案已从「购物车商品行」改为「购物车」，但第 3 组测试仍断言旧文案，因而失败；同步修正测试期望后原 3 组通过。随后新增旧快照缺失 `obstacles` 等字段的恢复用例，最终 4 组通过。
- 审查发现原撤回使用 `Object.assign` 会保留旧快照未包含的当前障碍，导致保存后仍为 STALE；现由 `applyConfirmedSpaceGeometry` 精确恢复白名单字段，并有纯函数及 UI 回归。弹窗顶部恢复“撤回或清空”二选一说明，撤回/清空共用忙碌与异常处理。
- 本轮实际执行 `pnpm --dir frontend build`、`pnpm --dir frontend e2e:space-review-facilities`、`pnpm --dir frontend e2e:space-review`、`BASE_URL=http://127.0.0.1:3003 pnpm --dir frontend e2e:workflows` 和 `MOCK_API=1 BASE_URL=http://127.0.0.1:3003 pnpm --dir frontend e2e:smoke`，均通过；UI 均拦截/模拟 API，生产预览无服务端错误。
- `git diff --check`、相对 main 的完整差异检查及 617 个变更文档相对文件链接检查通过。进度表 FLOW-004 汇总行已同步设施处理和当前验证边界；未把模拟 UI 结果记为真实数据库或人工业务验收。

## 2026-12-10 PR #82 一键复核版本一致性修复

交付：[PR #86](https://github.com/Chen-Minghuan/rsdp-office/pull/86)（原修复提交 `a5b33b96`）。

- 本地轮廓/重叠问题在发起送审时同步取值，汇总不再读取响应等待期间的新画布。
- 批量复核固定画布修订号与方案令牌，保存及确认使用同一版本；返回时已切楼层/方案则忽略结果，有后续编辑则不回填旧凭据，提示「送审版本：…；画布已有后续编辑，请重新复核」。
- 新增 `pnpm e2e:space-review-race`：分别延迟画布保存和复核响应，通过真实画区入口新增重叠空间，核对提交修订号、送审版本汇总和旧凭据隔离。该脚本模拟 API，不代替后端几何签发或并发事务验证。
- 验证：前端构建、消息格式单测（`node scripts/test-space-review-message.mjs`）、项目图片与复核异步专项、既有空间核对、主工作流及模拟冒烟 UI 全部通过，`git diff --check` 通过。浏览器为本机 Chrome；真实后端与数据库联调、业务验收及部署未执行。异步脚本初跑因遗漏「画新空间」入口、请求监听早于路由处理及删除按钮选择器重复而失败，修正后通过；该失败不是产品代码失败。

2026-12-14 合并验证：前端生产构建、复核消息单测、`e2e:space-review-race`、`e2e:space-review`、`e2e:project-floors`、`e2e:floor-references`、`e2e:workflows` 和 `MOCK_API=1 e2e:smoke` 通过。浏览器使用本机 Chrome 与模拟 API。Java/CAD 与当前主线一致，未复跑对应测试。真实后端联调、业务验收及部署未执行。

## 2026-12-14 PR 87 空间着色与自动复核

- 空间核对画布、列表与空间模板共用用途色板。未校准的正常空间显示「待校准」，无效轮廓、建筑约束问题或超容差重叠标红。校准快捷按钮沿用画布编辑和只读限制。
- 复核接口与画布凭据增加可选 `confirmSource`。两点校准后、空间几何编辑后和进入家具排版时的兜底核验使用 `SYSTEM_AUTO`，凭据不含人工操作人。几何编辑仅自动核验受影响的空间，改名保存不会补签其他失效空间。历史凭据及旧版显式确认请求兼容为 `MANUAL`。
- 系统核验通过显示「系统已核验」，满足空间核对阶段门禁。用户仍可显式单签或一键确认，在同一几何上将系统凭据升级为带操作人的 `MANUAL`。系统任务保留既有有效人工凭据。直达排版地址继续要求有效复核凭据，服务端重验几何与重叠。
- 待执行写入绑定楼层、账号和方案。人工复核沿用送审修订并只回填同一画布版本，切楼层、切方案或后续编辑后丢弃旧回执。沿用 [PR #86](https://github.com/Chen-Minghuan/rsdp-office/pull/86) 的送审版本汇总。 [PR #87](https://github.com/Chen-Minghuan/rsdp-office/pull/87)

| 验证 | 合并版本实际结果 |
| --- | --- |
| 构建与差异 | 锁定依赖安装、`pnpm build`、`git diff --check` 通过 |
| Java | `mvn -f backend/pom.xml test` 共 760 项，0 失败、0 错误、78 项按环境跳过。复核和门禁定向 37 项全部通过 |
| 前端单测 | `test:space-boolean`、`test:design-corrections` 和 `test-space-review-message.mjs` 通过。轮廓继承测试改用已有的 Jiti 解析相对依赖 |
| 模拟浏览器专项 | `e2e:space-review`、`e2e:space-review-race`、`e2e:space-obstacles`、`e2e:templates`、`e2e:project-floors` 和 `e2e:admin-audit` 通过 |
| 模拟浏览器通用回归 | `e2e:workflows` 和 `MOCK_API=1 e2e:smoke` 通过 |

竞态回归覆盖排队时切楼层、送审后继续编辑及自动与人工来源。建筑标注回归先核对刷新保存与复核失效，再显式确认并进入排版。管理员巡查使用现行的单桌模块测试，并验证只读空间没有校准快捷入口、人工签发按钮和复核写请求。真实数据库联调、识别业务验收及部署未执行。

## 2026-12-14 合并 main 与设施门禁回归

- 合并 `origin/main`（最终合并点 `813b81f8`，期间依次同步 `c90d719f`、`078e5b3e`、`813b81f8`；后两批仅 `docs/status.md` 存在文档冲突或完全无冲突）。第一批冲突集中在 `SpaceReview.vue`、`office.ts`、`package.json` 与本任务文档：`confirmAllSpaceReviews` 采用 main 的楼层串行同步、`MANUAL/SYSTEM_AUTO` 来源和送审修订一致性，同时保留设施处理守卫签名 `confirmAllSpaceReviews(source, beforeConfirm)`；守卫在服务端保存回写并合并 `STALE/CONFIRMED` 后、逐签前执行，设施拦截时返回 `null` 并由弹窗接管，界面不误报「画布已有后续编辑」。
- 前端脚本并存 `e2e:space-review-facilities`（本分支）与 `e2e:space-review-race`（main）。
- 验证：`pnpm --dir frontend build`、`test:space-review-facilities`、`e2e:space-review-facilities`、`e2e:space-review`、`e2e:space-review-race`、`e2e:catalog-selection`、`e2e:auth-session`、`e2e:auto-layout`、`e2e:workflows` 和 `MOCK_API=1 e2e:smoke` 均通过，`git diff --check` 通过；浏览器为本机 Chrome 与模拟 API。Java/CAD 未复跑，真实后端联调、业务验收及部署未执行。

## 2026-12-14 再次合并 main（`a0fdaac1`）

- 合并 `origin/main`（`a0fdaac1`，领先本分支 55 个提交）。文本冲突 3 处：`docs/status.md` 保留双方新增条目并去掉与正文重复的 PR #75 记录；`SpaceReview.vue` 的一键复核结果处理同时保留设施门禁接管（`facilityBlocked` 时不误报画布变更）与 main 的 `showReviewSummary` 分级提示；`office.ts` 同时导入 `SpaceReviewGeometrySnapshot` 与 main 的 `CustomerComment`。
- 语义冲突 1 处：main 新增的空间核对回归在「改宽度后加家具再一键复核」步骤会落入设施处理门禁并停留弹窗。按门禁语义调整脚本，改为先复核确认再添加家具（添加家具本身不使复核失效），后续断言不变。
- 验证：`pnpm build`、`test:space-review-facilities`、`e2e:space-review-facilities`、`e2e:space-review`、`e2e:space-review-race`、`e2e:workflows`、`MOCK_API=1 e2e:smoke` 和 `git diff --check` 通过；浏览器为 Playwright Chromium 与模拟 API。后端目录与 `origin/main` 完全一致，Java/CAD 未复跑；真实后端联调、业务验收及部署未执行。

## 2026-12-16 合并 main（PR #106 单房间复核与允许重叠）

- 合并 `origin/main`（`f2011fef`）。冲突：`docs/architecture.md`、`docs/product-requirements.md`、`docs/status.md` 保留双方记录并采用主线单房间入房与允许重叠口径；`SpaceReview.vue` 以主线 PR #106 为基合并本分支设施处理门禁与重叠定位指引。
- 语义调整：主线已允许跨空间重叠且不再因重叠签发失败或作废凭据，因此本分支不再在推进排版/一键复核/设施处理后以重叠阻断，`modifiedSpacesWithFacilities` 恢复为仅依据服务端 `STALE` 与设施/购物车；重叠定位改为从入房重叠弹窗「返回调整」展开，保留定位双方轮廓与相机框选能力。
- 验证：`pnpm build`、`test:space-review-facilities`（5 组）、`test-space-review-message.mjs`、`e2e-room-editing`、`e2e-space-review-facilities` 通过（模拟 API）；`mvn -f backend/pom.xml -Djava.awt.headless=true test` 共 948 项，0 失败、0 错误、126 项跳过；`git diff --check` 通过。真实 PostgreSQL 回滚用例、真实后端联调、独立 lint/typecheck、统一 CI 与人工验收未执行。

## 2026-12-16 自动复核仅限空空间

- `SYSTEM_AUTO` 与人工复核分开处理：只有完全为空的空间允许自动复核；非空空间仍可显式单个复核或通过「一键复核」进入既有撤回/清空流程。已有有效 `CONFIRMED` 凭据的空间不再发起自动复核，含家具时也可按原规则进入房间。
- 空内容判断复用设施汇总口径，覆盖归属空间的全部非 zone 对象、门窗等建筑约束、禁放区、布置区、通道、设施标注及该空间购物车行；`spaceStillHasContent` 也复用同一判断，避免清空核验和自动复核口径分离。
- 入房兜底复核在组件入口提示并阻止非空空间；store 的单个与批量 `SYSTEM_AUTO` 同步防护，避免其他调用方绕过。保存后的后台队列只处理空空间；全量自动复核队列只要包含非空待复核空间，就不调用会处理全部空间的批量接口，降级为逐个处理符合条件的空空间，其余空间保留人工复核。
- 验证：`pnpm --dir frontend build`、`pnpm --dir frontend test:space-review-facilities`（5 组）、`e2e:space-review-facilities`、`e2e:room-editing`、`e2e:space-review-race` 均通过。新增浏览器断言覆盖非空空间入房不发送 `SYSTEM_AUTO`、人工复核仍可进入、空空间正常自动复核，以及混合后台队列不调用批量接口且只签空空间；竞态回归继续覆盖保存/复核延迟、后续编辑和切楼层。浏览器均使用模拟 API。
- 入房专项新增内容空间后，清单会自动优先选择待确认内容空间，测试已显式返回主房间；竞态脚本的「画新空间」旧按钮名更新为现行「新建房间」。两处均为测试适配，未放宽业务断言。生产预览可打开登录页且服务端无错误，未使用真实账号进入业务页。
- 构建仍有既有重复自动导入、大 chunk 和 Nitro trailing-slash 警告；未运行独立 lint/typecheck。本轮未修改或运行 Java/CAD。旧 `e2e:space-review` 前一轮仍停在已移除的「进入家具排版 →」选择器，本轮未重跑，不能记为通过。真实后端/PostgreSQL、多用户并发和人工业务验收未执行；改动未提交、未推送。

## 2026-12-16 空间平移保持复核

- 空间整体平移不再使复核凭据失效，也不弹设施处理窗口。只有轮廓形状或面积发生变化时，才按空间内容继续执行门禁：有家具、设施、附属对象或购物车商品的空间保持人工撤回/清空流程，完全为空的空间仍可自动复核。用途和比例变化沿用原失效规则。
- 前端在几何更新前比较变更前后的复核形状，纯平移不再把 `CONFIRMED` 改为 `STALE`。服务端快照仍保存完整世界坐标，但比对时忽略 `x/y` 原点并把多边形换算为相对首顶点坐标，避免前端放行后保存再次失效；数值比较使用 `1e-6` 容差，房间方案等其他绝对坐标快照不受影响。
- 平移后的重复复核保持幂等，不追加新修订。边框缩放、同面积但轮廓不同、用途变化仍会失效；既有排版确认和布局失效逻辑未因本次平移豁免而放宽。
- 验证：设施纯函数增至 6 组并通过，覆盖平移、尺寸/面积变化、同面积不同边框、用途变化及旧矩形空间；`OfficeSpaceReviewServiceTest` 29 项通过。`mvn -f backend/pom.xml test` 全量 950 项，0 失败、0 错误，127 项按环境跳过。
- `pnpm --dir frontend build`、`e2e:space-review-facilities`、`e2e:room-editing`、`e2e:space-review-race` 通过。设施专项实际经过 store 移动和保存回执，核对含内容空间平移后保持 `CONFIRMED`、不发起自动复核、一键复核沿用已有凭据且不弹窗；随后扩大轮廓只拦截该变更空间。浏览器均使用模拟 API。
- 主线合入批量删除后，竞态脚本改用批量选择/删除，并补齐 `canvas/cart-transaction` 模拟响应；最终原竞态断言全部通过。生产预览可打开登录页且服务端无错误，未使用真实账号进入业务页。构建仍有既有重复自动导入、大 chunk 和 Nitro trailing-slash 警告。
- 真实后端/PostgreSQL、多用户并发和人工业务验收未执行；未运行 CAD、独立 lint/typecheck 或统一 CI。本次改动未提交、未推送。
