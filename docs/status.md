2026-12-31 [商品库筛选评审修复](project-knowledge/catalog-filter-and-pagination.md#2026-12-31-合并后修复) 为公共商品结果加上两分钟快照上限，保留同名本地分类，统一降级时的单色选项，并修复快速增删筛选条件。隔离 PostgreSQL 下 Java 1,453 项通过、7 项跳过，前端构建和两组模拟专项通过。

2026-12-31 [CAT-026 商品详情评审修复](tasks/CAT-026-product-catalog-reference-layout.md#2026-12-31-商品详情评审修复) 已同步远程主干并修复详情页规格与报价联动、收藏追加、本地规格标识和组合上限，兼容旧保存回执，评价改为空状态。隔离 PostgreSQL 下 Java 1,419 通过、7 跳过，前端构建及商品详情和组合模拟回归通过。两组旧浏览器脚本的定位超时在基线复现。

2026-12-31 [DEPLOY-010 测试站 Magpie 业务分组](tasks/DEPLOY-010-magpie-business.md) 按主分支恢复图纸四选一和空间生图五选一，参考摆位首选 Hydrogen，另可选 Qwen。受限测试密钥、模型列表及内网 TLS 预检通过。最终上线状态见测试流水线。

2026-12-31 [DEPLOY-009 测试站商品定位接入 Magpie](tasks/DEPLOY-009-magpie-test.md) 测试流水线第 44 次构建发布成功，合成双图经 Hydrogen 完成定位。随后发现基础 Compose 空变量覆盖百炼连接，测试专用覆盖文件已修正并验证默认及独立图纸网关两种配置。未更改正式站。

2026-12-30 [精简本地与部署配置模板](deployment.md#进阶环境配置) 两份模板各减至 14 行，进阶配置归入部署和生图说明。使用测试值对照了默认、自定义网关和显式空模型 ID 三种配置，Java 直启及两套 Compose 的网关和模型最终绑定一致。部署缺数据库密码、会话密钥或百炼密钥时仍会被拒绝。未启动服务或请求真实模型。

2026-12-30 [RENDER-025 退役旧异步生图协议](tasks/RENDER-025-image-protocols.md#2026-12-30-退役旧异步生图协议) 删除专用适配器、旧中转配置与部署变量。Nano Banana 使用 OpenAI 兼容中转。已保存的历史图可读，退役协议的待处理任务停止查询。Java 全量复跑 1,387 项，150 项跳过，0 失败。两套 Compose 配置解析通过。

2026-12-30 [RENDER-040 统一中转站连接解析](tasks/RENDER-040-vision-models.md#2026-12-30-统一连接引用) 生图、默认商品定位和 Gemini/GPT 图纸识别统一引用一份中转站连接。Qwen 保留百炼直连。Java 全量 1,391 项，150 项跳过，0 失败。使用模拟 HTTP 验证网关行为。

2026-12-30 [RENDER-041 生图及商品定位接入层修复](tasks/RENDER-041-model-access-hardening.md) 已编码待真实验收，基线 `bc35fa08`，首轮修复 `77fe87b4`，两轴评审与测试补全为工作区。普通审核合并、收费前复核、网关错误、旧图定位和诊断保持原实现；本轮将剩余动态提示词片段外置到 classpath，并补充 URL 先于内联图的混合响应回归。JDK 21 全量 1362 项，1209 通过、153 跳过、0 失败、0 错误。前端构建、效果图两项及图纸识别一项模拟专项通过；既往隔离 PostgreSQL 2 项通过，模拟冒烟失败保留原记录。本轮 Compose 复核被权限检查拦截，未调用真实模型或部署。

2026-12-30 [PR #147–#149 复审修复](tasks/PR-147-149-review-fixes.md) 家具复制与粘贴原子保存，下架商品副本回到待选品；原图识别加强底图权限、圆形碰撞和图例规格校验；组合生图支持状态版本保护和图片补下载，收藏部分取消后同步刷新。隔离数据库、定向模拟 UI 和构建结果见复审记录。

2026-12-30 [CAT-026 两项 skill 自查、主干合并与最终验证](tasks/CAT-026-product-catalog-reference-layout.md) 修复组合 render 准备失效仍可能收费提交、同幂等键并发冲突、标签归一化计数及换号异步残留；组合、保存队列、收藏弹窗和轮询均按 `sessionGeneration` 隔离。合入 `upstream/main@bc35fa08` 后迁移统一 `RenderImageModel`：组合弹窗默认不选模型，`RenderSave.model` 必填；同步模型走共享调度器，异步任务按 `manifest_json.modelRoute` 和历史地址查询。最终 Java 全量 **1367 项，0 失败、0 错误，149 项环境门控跳过**；`pnpm build`、分页/图片纯函数及 `e2e:product-combos`、`e2e:workflows`、`e2e:product-filters`、`e2e:favorites-page`、`e2e:topbar-nav`、`e2e:auth-session`、最新 `.output` 的 `e2e:catalog-selection` 全部通过。UI 均为模拟 API；真实 PostgreSQL、真实账号、真实收费 provider 和业务验收未覆盖。交付分支 `hxy/product-catalog-ui`，[PR #149](https://github.com/Chen-Minghuan/rsdp-office/pull/149)。

2026-12-30 [CAT-026 收藏分组、独立标签与项目菜单收尾](tasks/CAT-026-product-catalog-reference-layout.md) 商品与组合新增个人收藏时先在按钮旁选择真实分组；新增项目收藏只显示项目菜单，不再打开含个人页签的完整弹窗，已有项目收藏仍保留取消和调整入口。个人收藏新增按账号隔离的 `office_favorite_tag` 独立标签，支持多标签编辑、搜索和筛选；原有分组标签继续显示、筛选并带入编辑框，不会被新模型隐藏。收藏中心左栏统一放置内容类型、收藏标签和收藏分组，中间只保留搜索与条目列表；右侧收藏夹及收藏中心的“全部标签”均可展开/收起，箭头紧跟标题，折叠保留当前筛选。后端补标签所有权校验、事务锁及取消收藏/删除分组或组合后的孤立标签清理。最终验证通过：`pnpm build`，Java 定向共 45 项、0 失败（PostgreSQL 门控跳过 1 项），`e2e:product-combos`、`e2e:workflows`、重新构建后的 `e2e:catalog-selection`、`e2e:product-filters`、`e2e:favorites-page` 及 `git diff --check`。UI 均为模拟 API；真实数据库迁移、跨账号权限、旧后端重启后的真实登录接口和人工业务验收未覆盖，未提交、未推送。

2026-12-29 [CAT-026 产品库三栏目录、收藏分组与组合 AI](tasks/CAT-026-product-catalog-reference-layout.md) `/products` 桌面使用左筛选、中商品、右组合/收藏三栏，商品独立滚动、分页固定底部，左右栏复用空间编辑拖拽，窄屏恢复自然文档流。“打开收藏中心”为顶栏下独立三栏覆盖工作区；右栏个人收藏改为常驻标签筛选的扁平去重列表，“全部”显示全部收藏，点击标签只显示匹配商品/组合，不再渲染收藏夹目录。商品和组合“编辑”均直接进入完整收藏弹窗，支持个人多分组、跨项目收藏和取消收藏；组合点击展示整组图片，业务弹窗视口居中。`/products`、`/favorites`、`/products/local` 及本地商品详情均不显示空间工作树。组合第六格保留真实 AI render 任务链路，以商品内容哈希判定失效；另修复选品搜索重复请求。个人组合 membership 404 已定位为 8082 旧 JVM 未加载 17:32 编译的新路由，需重启后端后真实复验，项目收藏不调用该 GET。验证通过：最终生产构建、自动分页与图片预览测试、选品/筛选/主流程/组合/原收藏页/顶栏模拟 UI，以及 Java 定向 57 项；PostgreSQL 门控测试因未配置连接跳过 1 项。真实数据库迁移、真实账号接口、生图 provider 与人工验收未执行，待用户重启后端并实测；当前未提交、未推送。

2026-12-29 [RECOMMEND-007 职员桌柜型筛选与外延柜商品推荐规则](tasks/RECOMMEND-007-staff-desk-external-cabinet-matching.md) 需求收敛为仅修改职员桌商品推荐与绑定：推荐区新增“全部柜型/无柜基础桌/活动柜或桌下柜/外伸侧柜”筛选，条件贯通普通推荐、款式排序和正式应用；外延柜商品采用严格 `>1400mm` 门槛，普通职员桌和活动柜桌不变，不改家具模块、主续、柜体选品槽位或 AI 提示。人员有效活动宽度约 `>=1000mm` 需要商品侧有效桌面/柜体占用资料，不能由含柜总宽伪造计算。已保存实施方案及[后续家具模块修订记录](project-knowledge/staff-workstation-module-revision-backlog.md)；当前只读调查和文档变更，未编码、未运行测试、未提交。

2026-12-30 [RENDER-042 效果图审核独立重试](tasks/RENDER-042-quality-audit-retry.md) 合入异步渲染加固后叠加共用中转站、旧协议退役和审核重试。保留主干的 Astra 和异步尺寸补充。已保存效果图可单独重试审核，详情显示各阶段模型与网关主机名。隔离 PostgreSQL 下 Java 1,418 通过、7 跳过，前端构建、四组模拟回归及两套 Compose 校验通过。模拟冒烟在基线和集成版均卡在旧工位选项，真实计费调用及业务样本待验收。

2026-12-30 [RECOG-016 图纸 Qwen 直连百炼](tasks/RECOG-016-drawing-model-selection.md#2026-12-30-图纸-qwen-直连百炼)。图纸按模型选择两条网关，Qwen4-Max 直连百炼，Gemini 和 GPT 共用中转站。应用客户端使用现有账号验证了合成 PNG 与 PDF 第 2 页的房间、房名和尺寸，另用 PNG 结果验证了功能分区。Java 1199 通过、149 跳过，前端构建与模拟识别回归通过，真实项目图纸待验收。

2026-12-30 [RENDER-040 共用中转站](tasks/RENDER-040-vision-models.md#2026-12-30-共用中转站)。Nano Banana 生图、Hydrogen 商品定位和标准图片/PDF 识别共用一组中转站地址和密钥，商品定位默认绑定 Hydrogen 实例。Java 测试 1197 通过、149 跳过，两份 Compose 配置解析通过。现有中转站用双 PNG 合成样本返回有效商品坐标，真实项目业务验收待验证。

2026-12-30 [RENDER-040 家具定位 Vision 模型接入](tasks/RENDER-040-vision-models.md) 已编码待验证（`00f5f6fc`、`9ba9a082` 经 [PR #146](https://github.com/Chen-Minghuan/rsdp-office/pull/146) 合入 `bc35fa08`）。整图、局部和历史重新定位可选择独立识图实例；留空保持旧网关规则。评审补齐了失败路径 `requests` 诊断（`modelId`/`reasoningEffort`/`elapsedMs` 及 `model` 回退请求名）并新增 5 项测试。JDK 21 全量 1341 项，1189 通过、152 跳过、0 失败、0 错误；两份 Compose 五项定位环境变量传递验证通过。未调用真实模型，定位准确率待验收。

2026-12-29 本地 `main` 合入 [PR #145](https://github.com/Chen-Minghuan/rsdp-office/pull/145) 的产品画布和统一生图。保留 [RECOG-016](tasks/RECOG-016-drawing-model-selection.md#2026-12-29-合并-pr-145) 图纸识别模型切换及共用网关配置。Java 打包、前端构建、识别与效果图模拟回归及独立 PostgreSQL 升级验证通过。白模与模拟冒烟在 PR 单独版本复现相同失败。前后端已重启并完成本机检查。

2026-12-29 [RECOG-016 图纸识别统一网关](tasks/RECOG-016-drawing-model-selection.md)。图片/PDF 使用 PR #145 的 OpenAI 兼容网关。旧 Qwen 模型在网关返回 404，改用已验证的 Qwen4-Max。Gemini 4 Neon 和 GPT-6.2 Sol 保留，识别、尺寸和功能分区共用本次选择。Java、构建及识别专项通过，三个模型的 PNG 与 PDF 第 2 页隔离联调完成，真实项目图纸待验收。

2026-12-29 [RENDER-039 软装预览即时反馈与后台生成](tasks/RENDER-039-background-decor.md) 两种软装支持点击即站内离页、后台备图和编译、收费前复核及自动查询保存。前端构建、两套效果图模拟 UI、工作流、Java 全量（1299 项，144 跳过）及独立 PostgreSQL 专项通过。冒烟仍停在旧空间编辑文案；未调用真实供应商或进行业务验收。

2026-12-29 [PERF-005 效果图家具核价](tasks/PERF-005-render-prices.md) 已编码待验证：已选规格查询、公共款式并行核价及后台静默更新；真实只读对照响应 701 行缩到 2 行，上游请求 431 次降至 7 次。模拟、构建、Java 完整结果见任务记录。未做登录浏览器联调或生产验收。

2026-12-28 [RENDER-038 当前画布家具 footer](tasks/RENDER-038-product-markers.md#2026-12-28-当前画布家具-footer) 效果图结果区新增固定可见的横向家具栏，复用选品分组与缩略图；同款同尺寸合并并保留数量，不同尺寸分别展示，显示当前选品名称、尺寸与价格。前端构建、家具分组纯函数和效果图完整模拟 UI 回归通过；真实业务画布与后端联调未验收。

2026-12-28 [RENDER-038 效果图商品圆点与价格卡片](tasks/RENDER-038-product-markers.md) 已实现悬停预览、左键锁定与画布外解除、右键查看商品快照详情，工具栏支持重新定位和隐藏或恢复名称与单价。前端构建、效果预览和工作流模拟回归通过；独立冒烟仍在空间编辑旧文案断言失败。未调用付费模型或进行真实业务验收。

2026-12-28 [RENDER-037 Hydrogen 输出截断修复](tasks/RENDER-037-gemini-product-location.md) 已调整预算、推理强度与诊断。三次旧调用均用满 4096 输出 Token，因缺少结束原因不能确认截断。Java 全量 1285 项，1141 通过、144 跳过，0 失败、0 错误；前端构建和效果预览模拟通过。修复后未做真实调用，待验证网关参数和定位效果。

2026-12-28 [RENDER-037 商品定位切换 Gemini 4 Hydrogen](tasks/RENDER-037-gemini-product-location.md) 已实现。整图、局部、历史重定位复用 Nano Banana 3 的 OpenAI 连接，生图与 Qwen 质量审核不变。Java 全量 1269 项，1125 通过、144 跳过、0 失败、0 错误；未用真实成图调用 Hydrogen，待真实样本验收。

2026-12-28 [RENDER-036 商品定位与审核解耦](tasks/RENDER-036-product-location.md) 已实现独立整图定位、密集区域补查、候选分层、诊断统计和历史手动重定位，取代 RENDER-035 的串联核验。Java 全量 1260 项，144 跳过，0 失败、0 错误。前端构建、效果预览及工作流模拟通过；独立冒烟仍在空间编辑旧提示语断言失败。未用真实成图调用付费模型，待真实样本验收。

2026-12-28 [RENDER-035 Gemini 装修选品效果图商品框](tasks/RENDER-035-product-hotspots.md) 已实现同机位投影、成图审核与交互画布。仅绘制通过核验的商品框，未定位实例保留在快照清单。前端构建、3D 单测、效果预览及工作流模拟 UI 通过；独立冒烟在空间编辑旧提示语断言失败。Java 全量复跑 1255 项，144 跳过，0 失败、0 错误。未执行真实计费生图或业务验收。

2026-12-27 [SE-020 产品画布页内效果预览](tasks/SE-020-enter-product-canvas.md#2026-12-27-产品画布页内效果预览) 产品画布确认视角后切换到页内预览，设置与生成记录在右侧，刷新保留预览。移除空间编辑的白模和 AI 快捷入口；正式生成、记录和缩略图跳转到产品画布并复核方案版本。前端构建、路由单测和 8 项模拟 UI 回归通过，未做真实联调、计费生图或业务验收。

2026-12-27 [SE-020 确认视角后打开效果预览](tasks/SE-020-enter-product-canvas.md#2026-12-27-确认视角后打开效果预览) 产品画布右侧「确认视角」保存成功后打开「单空间效果预览」，不自动生图。前端构建和白模模拟 UI 回归通过，未做真实联调或业务验收。

2026-12-27 [RENDER-034 六模式结构化提示词](tasks/RENDER-034-structured-render-prompts.md) 已实现并完成本地契约验证，待真实视觉初筛。固定机位只保留已有剖视，装修分饰面与软装策略，座椅归属存疑时逐件回退。48 组装修模拟提交通过，29 组基线输入配对一致。Java 专项 256 项（1 跳过），全量 1250 项（144 跳过），均 0 失败、0 错误。未执行真实计费生图或业务验收。

2026-12-27 [RENDER-033 Gemini 装修选品固定风格](tasks/RENDER-033-gemini-decor-style.md) 已按空间名称和所选风格追加材质、配色、光照与共同约束，未勾选软装也生效。16 种组合模拟提交通过；Java 全量 1202 项（144 跳过），0 失败、0 错误。未做真实计费生图与视觉验收。

2026-12-27 [RENDER-032 Gemini 装修选品软装动态提示词](tasks/RENDER-032-gemini-soft-decor.md) 已按绿植、墙饰和线性灯勾选项追加软装引导与共用约束。八种组合模拟提交通过；Java 全量 1193 项（144 跳过），0 失败、0 错误。未做真实计费生图与业务验收。

2026-12-27 [RENDER-004 全类型家具聚合与固定视角操作](tasks/RENDER-004-3d-furniture-interaction.md#2026-12-27-全类型家具聚合与固定视角操作) 3D 侧栏合并所有同类型、同图例形态和同尺寸家具，保留逐件选择与属性；内容区独立滚动，产品画布「确认视角 / 重置」固定底部。前端构建、白模与提案册 3D 模拟 UI 回归通过；未做真实后端或业务验收。

2026-12-27 [RENDER-031 Gemini 装修选品朝向核对](tasks/RENDER-031-decor-orientation.md) 已实现四图提交与逐件使用朝向约束。前端构建、效果预览模拟 UI 回归通过；Java 全量 1186 项（144 跳过），0 失败、0 错误。未做真实计费生图与业务验收。

2026-12-27 [RENDER-030 统一效果图提示词编译与提交](tasks/RENDER-030-unified-prompt-compiler.md) 已完成后端重构与本地模拟验证。六种模式统一编译，图号与实际图片同源，保存最终正向文本及私有负向文本。Java 专项 181 项（1 跳过），全量 1175 项（144 跳过），均 0 失败、0 错误。未做真实数据库、供应商联调或业务验收。

2026-12-27 [RENDER-029 已生成效果图下载](tasks/RENDER-029-preview-image-download.md) 已修复本地跨端口下载缺少会话及 401 跨域响应头的问题。Java 专项 11 项、前端构建及模拟 UI 回归通过，待重启后端后用真实登录会话核对。

2026-12-27 [RENDER-028 生图执行、交付与生成策略解耦](tasks/RENDER-028-generation-policy.md) 已完成后端重构和本地模拟验证。协议声明执行方式及补下载支持，生成策略独立，保持前端接口和远程异步流程不变。Java 专项 97 项（1 跳过），全量 1167 项（144 跳过），均 0 失败、0 错误。未做真实数据库、供应商联调或业务验收。

2026-12-27 [RENDER-027 OpenAI 结果补下载](tasks/RENDER-027-openai-download-recovery.md) 已实现并完成本地模拟验证。OpenAI 先保存图片地址，查询时仅补下载，最多 4 次，不重新提交生图。Java 专项 69 项（1 跳过），全量 1155 项（144 跳过），均 0 失败、0 错误。前端构建及模拟效果图 UI 回归通过。未配置 PostgreSQL 测试库，未做真实收费生图、部署或业务验收。

2026-12-26 [RENDER-026 后台生图共享调度器](tasks/RENDER-026-shared-render-scheduler.md) OpenAI、MiniMax 改为单 JVM 共享调度，默认总并发 6、每模型 2、等待 10、排队时限 15 分钟。按行锁领取并核验快照参考图，等待与执行租约分离。专项 66 项通过，Java 全量 1145 项（144 跳过，0 失败、0 错误），两套 Compose 配置检查通过。未做真实生图、生产压测或业务验收。

2026-12-24 [RENDER-021 装修底图＋已选商品使用已保存 3D 机位](tasks/RENDER-021-decor-render.md#2026-12-24-装修底图已选商品改用已保存-3d-机位) MiniMax H3 / `gemini-nano-banana-3` 的 `decor-products` 图1 改为按 localStorage 已存 3D 机位离屏渲染的 Three.js 装修底图（保留装修风格与软装，无保存机位回退默认机位并提示）；图2 由前端传透视像素锚点 `labelPoints`、后端按权威 F 编号绘制为同机位 F 编号图；图3 商品参考板不变。标准多图、单图软装与 Qwen 保留排版不变。`mvn -f backend/pom.xml test` 1119 项（0 失败/0 错误/144 跳过）、前端 `pnpm build`、`pnpm test:furniture3d`、`pnpm e2e:render-preview`（模拟 API + Chromium WebGL，移除脚本内既有失效 `functional-category-workstation` 两行后全流程通过）均通过；真实计费生图与真实账号验收未执行。

2026-12-24 [SE-020 产品画布视角确认与本地记忆](tasks/SE-020-enter-product-canvas.md#2026-12-24-视角确认与本地恢复) `/product-canvas` 右侧边栏底部新增「确认视角」，按工作区+空间键把当前 3D 相机位置与 OrbitControls 目标点写入 localStorage，刷新或离开重进自动恢复；已确认或本地有数据时右侧显示「重置」，点击清除对应缓存、隐藏重置并恢复默认取景。其他复用页面经 `persistCameraView=false` 不受影响。`pnpm test:furniture3d`、`pnpm build`、`pnpm e2e:white-model`、`pnpm e2e:proposal-3d`（均模拟 API）通过，按钮截图已目检；真实账号/后端验收未执行。

2026-12-24 [Nano Banana 3 接入 OpenAI 兼容中转](render-configuration.md#后端配置) 增加同步后台生图和 PNG 转存。Java 1,117 项，144 项跳过，0 失败。前端构建通过，单张合成图通过真实网关生成，完整浏览器业务验收未执行。

2026-12-24 [RENDER-004 WASD 替代方向键](tasks/RENDER-004-3d-furniture-interaction.md#2026-12-24-wasd-替代方向键) 3D 视角平移与选中家具微调快捷键由方向键改为 W/A/S/D（Shift 大写键帽同样生效），步长、视角方向换算、输入控件/只读/关闭隔离不变，方向键不再移动。`pnpm test:furniture3d`、`pnpm build`、`pnpm e2e:white-model`、`pnpm e2e:proposal-3d` 通过，UI 为全模拟 API；真实业务验收未执行。

2026-12-23 [RENDER-004 3D 方向键水平移动视角](tasks/RENDER-004-3d-furniture-interaction.md#2026-12-23-方向键水平移动视角) 未选中家具时方向键按当前视角同步平移相机和观察目标，默认/Shift/Alt 为 100/500/10mm；可编辑且选中家具时保留 10/100/1mm 微调，装修预览和只读模式始终平移视角，不写设计数据。`pnpm test:furniture3d`、`pnpm build`、`pnpm e2e:white-model` 通过，UI 为全模拟 API；独立浏览器预览因会话 401 未进入业务页，真实业务验收未执行。

2026-12-23 [SE-020 产品画布默认装修视角](tasks/SE-020-enter-product-canvas.md) `/product-canvas` 打开时默认选择「浅灰商务」与「人眼视角」，无可用取景点时沿用俯视降级；空间编辑和提案册的原始白模默认值不变。前端 `pnpm build`、`pnpm e2e:white-model` 通过，UI 为模拟 API；指定真实空间因会话 401 未做业务验收。

2026-12-23 [SE-020 产品画布接入交互式 3D 白模](tasks/SE-020-enter-product-canvas.md) 独立 `/product-canvas` 内联复用现有 Three.js 白模和同一 Office 画布数据，接通楼层/空间初始化、家具编辑与撤销、选品、AI 概念效果图、只读、关闭返回及 2D 同家具定位；修复画布挂载初始化清除定位选择的竞态。最终前端 `pnpm build`、`e2e:white-model`、`e2e:topbar-nav`、`e2e:workflows` 通过；UI 均为模拟 API。真实预览因会话 401 停留登录页，指定楼层/空间未做真实业务验收，四态入口完整业务区分仍未覆盖。

2026-12-29 合并 PR #143 并修复四项评审问题。覆盖识别核对空间结构版本，撤销恢复被替换的结构行；画布保存沿用空间树排序；CAD 恢复记录只采纳同楼层最新回执；项目切换后屏蔽旧项目排序失败的回写。[SPACE-003 验证记录](tasks/SPACE-003-space-structure-sync.md#pr-143-合并评审修复)。

2026-12-28 PR 分支 `yxj/space-tree-sync-order`（待合并）：① CAD 后台识别对齐 JPG 后台链路（`background=true` 时走 `startCad` 先落盘源文件与 QUEUED 进度再异步调 cad-parser，保留 `.dxf` 后缀与原文件名，任务号在 analyze 返回前切层/离开页面也写入原楼层 sessionStorage 供返回恢复；失败/队列满标记 FAILED）；② 识别覆盖确认时通过画布+选品事务专用 `replaceStructureSpaces` 在同一事务内清空本楼层旧结构空间行并按新画布重建，空间结构树与下方空间规划表只保留本次识别空间（普通保存沿用主线同步规则，不动其他楼层与文档手画楼层）；③ 空间结构树整行鼠标左键拖拽同层排序（5px 阈值区分普通点击、插入位置线、跨层不落点、搜索与只读禁拖），当前楼层下方空间规划表按同一 `sort_order` 联动显示顺序，画布几何与家具不动，排序接口校验 EDIT 权限、结构版本与完整 ID 集合，保存失败回滚。验证：基于最新 `upstream/main`（`83d965e4`）独立隔离，全量 Java **1,135 项通过、0 失败/错误、10 项环境跳过**（全新独立 PostgreSQL 测试库）；`pnpm build`、`test:space-structure` 及模拟 API 的 `e2e:cad-background`、拖拽 e2e、`e2e:overwrite-recognition`、`e2e:space-structure`、`e2e:overview-upload` 通过。`e2e:workflows` 在 `e2e-workflows.mjs:1178`（`project-overview-drawing` 期望 0 实际 1）失败，未改代码的 `upstream/main`（`83d965e4`）基线对照复现完全相同的失败，判定为上游既有基线问题。真实 AI/CAD 外部服务与页面全链路人工联调未执行。

2026-12-28 [PR #128–#142 本地主线整合](tasks/INTEGRATION-128-142.md)。核对并纳入 15 个 PR 的当前 HEAD，修复产品画布价格与并发上下文、清空范围、结构树同步、家具分组与阵列、排版容量和门墙几何。独立集成分支通过生产构建、定向浏览器模拟回归及隔离 PostgreSQL 的 Java 全量 1,128 项。

2026-12-22 [SE-R11 家具阵列与帮助菜单](tasks/SE-R11-furniture-array-and-help.md) 保留房间内家具行列阵列：选中家具后由选中操作条「阵列」设置列数/行数/横纵间距（默认横向 0 mm、纵向 800 mm=自动布局紧凑档排间距），打开面板及改参数即时虚线预览，面板仅保留「应用阵列」；预览与提交共用同一纯函数偏移公式，职员桌系列（直线桌/L桌/弧形L桌/Y桌/四人桌/对桌）阵列时每排独立成组且首件主桌、同排其余续桌（第一排续在原主桌组），椅子、柜子、会议桌、主管/高管桌等其他家具不增加主续，提交进入既有撤销历史；本轮按用户要求撤销通用独立图元（矩形/圆形/L 形折线）与家具六向对齐（含入口、Store、纯函数与测试）。帮助菜单「快捷键 / 帮助中心 / 新手教程 / 提交反馈」保留并打开真实弹窗内容，工具表含阵列说明且不再含已撤销入口。验证：`test:furniture-array`、`pnpm build`、`e2e:canvas-help`、`e2e:furniture-array`（Chrome + 独立预览 + 模拟 API）与 `git diff --check` 通过；已合并 `upstream/main`（`7270b2a0`）并提交 [PR #136](https://github.com/Chen-Minghuan/rsdp-office/pull/136)（mergeable clean）；真实后端/PostgreSQL、Java/CAD 与人工验收未执行。

2026-12-22 [SE-R09 组长评审修复](tasks/SE-R09-furniture-lock-style.md#2026-12-22-组长评审修复后通过) 按 PR #131 评审修复三点：自动成组/合并前检查所有会被改写的现有家具，涉及锁定桌则跳过合并与成组，目录放置与拖动贴边均保持两桌独立；批量粘贴样式先构造整批候选后的最终占地图，再统一校验重叠/边界/禁放区/通道，互撞时整批拒绝并保留原对象；保存期间禁用工具栏锁定与粘贴样式按钮，两个写入口明确返回「正在保存，请稍后重试」且不改变状态。`pnpm test:furniture-style`、`pnpm e2e:furniture-lock-style`、`pnpm test:manual-furniture-growth`、`pnpm e2e:manual-desk-groups`、`pnpm test:room-layout-paste`、`pnpm build` 与 `git diff --check` 通过（模拟 API / 纯函数）；真实后端、真实账号与人工验收未执行。

2026-12-21 [SE-R09 单件家具锁定与样式粘贴](tasks/SE-R09-furniture-lock-style.md) 家具新增单件 `locked` 字段（随画布 JSON 持久化，无数据库迁移）及 session-only 样式剪贴板；锁定家具可选中并在右键尺寸弹窗查看，拖动、删除、旋转/镜像/移动/批量改尺寸/替换/扩展/重新排版等写入口统一拦截并提示，锁定/解锁可撤销重做且刷新保留。样式字段限定款式/模块快照/名称/宽深/高度/侧翼/镜像；粘贴只更新这些字段，位置、旋转、归属、商品绑定与锁定状态保留；款式/尺寸/侧翼/镜像变化按原位置校验占地（边界、重叠、禁放区、通道），失败整批保留原对象；锁定目标拒绝粘贴，锁定来源可复制，副本文具不继承锁定。画布选中操作条新增锁定/解锁、复制样式、粘贴样式及 `Ctrl+Alt+L/C/V` 快捷键。`pnpm build`、`test:furniture-style`、`e2e:furniture-lock-style`、`e2e:delete-modules`、`test:room-layout-paste` 与 `e2e:room-context-actions` 通过（模拟 API）；`e2e:multi-furniture` 停在既有工具栏「拖动」文案断言未计通过；真实后端/账号验收未执行。

2026-12-21 [SE-R10 补产品画布内容与方案上下文](tasks/SE-R10-product-canvas-context.md) 产品画布替换占位页为真实内容：展示真实排版预览与逐家具商品名称/规格/价格及已选/待选/合计；携带项目、楼层、房间与有效方案（后端当前激活槽/确认状态）并同步 URL，支持房间/楼层切换、刷新直达与返回对应空间。整层/选品步骤入口、页面与后端上下文接口统一判定未保存、待复核、待确认排版与只读账号；只读可查看并提示只读、页面仅保留返回空间。新增 `GET /api/v1/office/floors/{floorId}/product-canvas`，正式推荐/选品入口补充空间复核确认后端校验。验证：`test:product-canvas`、`pnpm build`、`e2e:product-canvas`、`e2e:topbar-nav`、`e2e:admin-audit` 与 Java 全量 1096 项（0 失败、0 错误、137 跳过）通过；`e2e:workflows`（默认自动布局页签旧断言）与 `e2e:product-scheme`（既有模板 ID 轮换断言）为基线失败；真实后端/数据库联调与人工验收待补。

2026-12-23 对分支 `zwx/feat-Space-Clearance`（`main`..`6e0b9631`）开展规范/需求双轴评审与测试补全。复测基线确认：构建、6 个自起预览模拟 e2e 与 `e2e:workflows` 通过，`MOCK_API=1 pnpm e2e:smoke` 仅停在 `e2e-smoke.mjs:103` 既有提示文案断言。本轮修复与补全（已提交于 `ad11fd34`）：`clearFloorDrawingAndSpaces` 清空目标快照 `blank` 改为 `true`；`deleteDrawingAndSpaces` 在读取 IndexedDB 后复查楼层/账号上下文再清理 `fileMap` 与本地预览；`confirmDeleteDrawing` 异步返回后复核楼层/作用域/权限；清理 SPACE-003 死 CSS；`e2e-overview-upload` 补关闭/遮罩取消、远端图纸被替换拒绝、仅远端锁定空间拒绝、无 `zoneId` 楼层备注保留与原图备份/撤销恢复/跨刷新持久化断言，`e2e-batch-delete` 补关闭按钮与遮罩取消、无 `zoneId` 楼层便签保留与 `designZoneId: null` 断言。修改后 `pnpm build`、扩展后的 `e2e:overview-upload` 与 `e2e:batch-delete`、复跑的 `e2e:overwrite-recognition`、`e2e:canvas-entry-guard`、`e2e:vision`、`e2e:admin-audit`、`e2e:workflows` 及 `test-cart-line-reduction`/`test-zone-content-clear` 全部通过，`git diff --check` 与文档相对链接检查通过。遗留评审关注项：提交 `a3721672` 混入了工作区原有的移除「当前楼层图纸」卡片（含只读巡查不再显示图纸预览/放大入口）与上传背景图改动；锁定空间拒绝仍仅前端守卫，后端沿用既有权限与 CAS；独立 lint/typecheck、Java/CAD、真实后端/数据库联调与人工业务验收未执行。

2026-12-23 [SPACE-003 空间核对页工具栏一键清除空间](tasks/SPACE-003-toolbar-clear-all-spaces.md)。`SpaceToolbar` 最右侧新增「一键清除空间」按钮（仅空间核对页显示，房间排版页不显示；EDIT 权限且有空间、无操作阻塞时可用），二次确认弹窗展示当前楼层、待清除空间列表与每空间家具数量（14px 主说明、分隔线行式列表、锁定琥珀提示块与红色危险确认按钮），确认后复用 `store.deleteZones` 一次 `canvas/cart-transaction` 原子事务清除当前楼层全部空间、空间内内容与关联购物车选品，保留楼层图纸底图与参考图；锁定空间弹窗提示并禁用确认，失败保留原数据并在弹窗显示原因，成功后写入撤销快照可一次撤销恢复（再次清除刷新后仍为空态）。验证通过：`pnpm build`、`pnpm e2e:batch-delete`、`BASE_URL` 指向本地预览的 `pnpm e2e:workflows`；`pnpm e2e:space-marquee` 停在 `e2e-space-marquee-delete.mjs:256` 409 等待超时，已用 `git stash` 在干净 HEAD `a3721672` 复现同样失败，确认为既有基线问题。均为拦截 API 模拟验证，未执行 Java/CAD、真实后端/数据库联调与人工验收；已提交于 `e93443c8`、`6e0b9631`。

2026-12-23 [UPLOAD-008 总览删除楼层平面图并清空空间](tasks/UPLOAD-008-overview-floor-drawing-delete.md)。项目总览「识别图纸」下方新增「删除楼层平面图」按钮（仅当前楼层有图纸且具备 EDIT 权限的非文档手画楼层显示），「识别图纸」按钮本身也改为当前楼层无平面图时隐藏（原为显示但禁用）；二次确认后经一次 `canvas/cart-transaction` 原子事务删除图纸、全部空间及家具/泡泡图/设施/空间归属对象和空间对应选品，保留项目/楼层参考图与楼层级公共对象并写入撤销快照（原图暂存 IndexedDB 备份表供撤销回读）。存在锁定空间拒绝删除，409/远端图纸变更失败保留原数据并可重试。验证通过：`pnpm build`、`pnpm e2e:overview-upload`（含新增删除显隐、权限、锁定、409 失败保留与成功刷新持久化断言）、`pnpm e2e:overwrite-recognition`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:workflows`（`BASE_URL` 指向本地预览）、`git diff --check`；`MOCK_API=1 pnpm e2e:smoke` 仍停在 `e2e-smoke.mjs:103` 空间选择工具提示文案的既有基线断言，未计通过。均为拦截 API 模拟验证，未执行 Java/CAD 测试、真实后端/数据库联调与人工业务验收；已提交于 `a3721672`（该提交同时包含工作区原有的总览上传背景图与移除图纸卡片改动，详见任务文件「交付与下一步」）。

2026-12-25 家具离墙距离数值精确输入、沿墙构件离墙距离编辑与门型扩展（单开门 / 双开门含子母门 / 推拉门，含 3D 白模实体建模）：① 选中家具（单选/多选/组合）时 `LayoutDimensions.vue` 切换为计算选中集合到四侧真实墙边距离，离墙尺寸线高亮蓝色 `#2563eb` 并显示带铅笔图标的白底蓝框可点击胶囊按钮（无额外提示文案），点击弹出内联 mm 输入框刚体平移（复用移动/锁定/碰撞/撤销/确认失效链路；未选中保持灰绿只读文本）。② 选中门（`DOOR_CLEARANCE`）、双开门（`DOUBLE_DOOR`）、推拉门（`SLIDING_DOOR`）、门洞（`DOOR_OPENING`）或窗（`WINDOW`）时，`CanvasBoard.vue` 在墙段显示 `[距墙端 1 / 构件宽 / 距墙端 2]` 内联尺寸框并在属性卡提供双端离墙距输入，复用 `obstacles.ts` 有限墙段投影与贴墙/防窗冲突校验并支持撤销与防重复历史记录。③ 建筑标注 → 建筑构件「门」二级子菜单包含 **单开门 / 双开门 / 推拉门**：`SLIDING_DOOR` 使用门前净空禁放矩形（默认深 `600 mm`、最小 `100 mm`）并渲染双扇错位推拉门图例；`DOUBLE_DOOR` 使用 35 点严格简单双四分之一圆扇形多边形（默认等宽，支持独立编辑左/右扇宽作为子母门、`切换开向`、`左右互换`、`等宽`、单扇最小 `100 mm`），二者 `excludesFloorArea: false` 并接入 Java 后端 `SpatialObstacle` / `RenderArchitecturalOpenings` manifest 与硬性避障校验。④ 3D 白模（`whiteModel.ts` + `doorModel.ts`）为 `DOUBLE_DOOR` 与 `SLIDING_DOOR` 生成完整门框、门套与实体门扇模型（双开门按 `leftLeafRatio` 开启两扇木门并保留合页/拉手；推拉门包含上下双滑轨、错位透明玻璃门扇与双侧拉手），不再在地面残留扁平阴影块。验证通过：`test:wall-distances`、`test-furniture3d.mjs`、`corepack pnpm build`、`e2e:wall-distance-input`（模拟 API）、`e2e:sliding-door`（模拟 API）、Java 定向 `OfficeLayoutValidationPolicyTest` + `RenderArchitecturalOpeningsTest`（55/55，0 失败）及 `git diff --check`。既有基线无关失败（未计为通过）：`test-white-model.mjs` 在 `review.ts` 既有的 `~/utils/drawingContext` 解析处报 `ERR_UNSUPPORTED_RESOLVE_REQUEST`，`e2e:canvas-dimensions` 停在 `canvas-zoom-control` 滑块选择器超时，`e2e:space-obstacles` 停在 `functional-category-workstation` 超时。真实后端/数据库联调、CAD 测试、独立 lint/typecheck 与人工业务验收未执行。

2026-12-23 将远程 `origin/main`（`6783a07f`）合入 `zwx/fix-Toolbar`，解决 `docs/architecture.md` 与 `docs/status.md` 两处文档条目冲突，两侧记录并存保留。`pnpm test:layout-planning`、`pnpm test:drawing-context`、`pnpm test:split-reassign`、`pnpm build`、模拟 UI `pnpm e2e:geometry-content-guard` 与 `git diff --check` 通过；未执行 Java/CAD、真实后端/数据库联调与人工验收。

2026-12-23 [GEOM-024 尺寸校准底图归属](tasks/GEOM-024-calibration-drawing-provenance.md)。`ZoneObject` 增加稳定 `calibrationDrawingId`：识别、带图手画、拆分及同源布尔结果记录或继承当前底图，混合来源保持独立；校准仅调整当前底图校准组并区分仅补归属与真实几何变化。更换底图后同一端点/长度连续应用两次，原 `4000 × 3000 mm` 房间保持尺寸、独立比例和复核确认，不再被错误放大；带家具的新画当前底图空间在实际调整比例时仍进入内容保护。`pnpm test:layout-planning`、`pnpm test:split-reassign`、`pnpm build`、模拟 UI `pnpm e2e:geometry-content-guard` 与 `pnpm e2e:workflows` 通过；`pnpm e2e:review-measure` 停在未校准提示条既有基线断言，`pnpm e2e:space-review` 停在待复核颜色既有断言。未执行 Java/CAD、真实后端/数据库联调与人工验收。

2026-12-22 将远程 `origin/main`（`2f788bcb`）合入 `zwx/fix-Toolbar`，仅 `docs/status.md` 存在文本冲突：两侧进度条目并存保留，PR #129 记录采用主线最新表述（补充同图纸页原始轮廓唯一匹配、结构保存拒绝停用分区与过滤旧代次），代码文件自动合并后保留本分支新底图校准逐空间判断（`zoneCalibrationScale` 过滤目标空间与守卫弹窗行一致）。验证通过：`pnpm build`、`pnpm test:layout-planning`、`pnpm test:layout-facilities`、`pnpm test:auto-layout`、模拟 UI `pnpm e2e:geometry-content-guard` 与 `e2e-space-rotate-handle.mjs`、`git diff --check`；未执行 Java/CAD 测试、真实后端/数据库联调与人工验收。

2026-12-22 [RECOG-003 与 GEOM-021 新底图校准保留已有毫米空间](tasks/RECOG-003-dimension-calibration.md#新底图校准保留已有毫米空间2026-12-22)。新增逐空间校准判断：在已有毫米空间的楼层上传未校准新底图做两点校准时，只换算源坐标空间，已有毫米空间保持原尺寸/对象且不触发内容拦截；已校准底图再次校准仍按各空间旧比例换算。`pnpm test:layout-planning`、`pnpm build` 与本机 Chrome 模拟 `pnpm e2e:geometry-content-guard` 通过；未执行 Java/CAD、真实后端/数据库与人工验收。

2026-12-22 将远程 `origin/main`（`7270b2a0`）合入 `zwx/fix-Toolbar`，解决 5 处冲突：`docs/status.md` 两侧进度条目并存保留并去除重复的旧版项目分类兼容条目；`useFloorDrawingUpload.ts`、`canvas.vue`、`office.ts` 采用主线 PR #123 的独立识别任务与受版本保护的覆盖事务实现，保留 `office.ts` 仅在无远端画布或采纳远端画布时采纳远端购物车的守卫；`e2e-overwrite-recognition.mjs` 合并 6F/7F 楼层模拟数据，采用主线描摹稿替换、并发保存与锁定复核场景，并保留会话核对期间禁用识别及缓存进度提示断言，移除与主线新任务模型不符的失败保留任务和冲突后载入远端房间断言。验证通过：`pnpm build`、`test:canvas-cache-sync`、`test:drawing-context`、`test:manual-furniture-growth`、`test:space-categories`、模拟 UI `e2e:overwrite-recognition`、`e2e:canvas-entry-guard`、`e2e:overview-upload` 与 `git diff --check`；未执行 Java/CAD 测试、真实后端/数据库联调与人工验收。

2026-12-22 将远程 `origin/main`（`39536508`）合入 `zwx/fix-Toolbar`，解决 2 处冲突：`docs/status.md` 两侧进度条目并存保留；`CustomModuleDialog.vue` 保留本分支的分组自定义图例下拉，并改用主线去重后的 `furnitureCatalogSeatlessTemplates` 作为条目来源，同步更新 `e2e-custom-modules.mjs` 的单桌模板 ID 与显示名称断言。验证通过：`pnpm build`、`pnpm test:manual-furniture-growth`、`pnpm test:rule-layouts`、`pnpm test:layout-planning`、`pnpm test:space-categories`；模拟 UI `pnpm e2e:custom-modules` 通过分组下拉断言后停在主线已移除的旧自动布局入口 `functional-category-workstation`（第 180 行，合并前主线基线既有失败），`pnpm e2e:workflows` 停在主线默认展开自动布局后的页签选中断言（第 1270 行，主线基线既有失败）。未执行 Java/CAD 测试、真实后端联调与人工验收。

2026-12-21 将远程 `origin/main`（`a091f60d`）合入 `zwx/fix-Toolbar`，解决 2 处冲突：`docs/status.md` 两侧进度条目并存保留；`e2e-workflows.mjs` 保留本分支旧图纸页下线重定向与入口断言，并采用主线 6 项顶部导航（新增「产品画布」）。验证通过：`pnpm build`、`pnpm test:space-categories`、`pnpm test:layout-planning`、`pnpm test:manual-furniture-growth`、`pnpm e2e:topbar-nav`、`pnpm e2e:workflows`（后两者为模拟 API）；未执行 Java/CAD 测试、真实后端联调与人工验收。

2026-12-21 [LAYOUT-005 家具图例分类下拉](tasks/LAYOUT-005-custom-and-manual-modules.md#2026-12-21-家具图例分类下拉与手动排版提示精简) 与 [WORKSPACE-009 顶栏账号入口紧凑布局](tasks/WORKSPACE-009-overall-plan-topbar.md#2026-12-21-顶栏账号入口紧凑布局)。`CustomModuleDialog.vue` 以按家具类别分组、默认展开首类的自定义下拉替换原生 `select`，支持展开/折叠、点击外部关闭与 Esc 先关下拉；`groupFurnitureCatalogTemplates()` 抽为可测纯函数并在 `test:manual-furniture-growth` 覆盖分组顺序与目录完整性。`ProductLayoutEditor.vue` 移除手动排版多余提示文案；顶栏用户入口收窄并将头像移至用户名右侧，浮层宽度与触发入口一致。验证通过：`pnpm build`、`pnpm test:manual-furniture-growth`、`pnpm e2e:custom-modules`（适配当前「进入房间」入口与 11 个单桌图例目录）、`pnpm e2e:account-center`、`pnpm e2e:topbar-nav`、`pnpm e2e:workflows` 与 `git diff --check`，均为模拟 API。`pnpm e2e:product-scheme` 停在既有空间模板 ID 轮换断言（脚本第 521 行）、`MOCK_API=1 pnpm e2e:smoke` 停在既有总览拖动提示文案断言（脚本第 103 行），均为分支基线既有失败，与本次改动无关；未改 Java/CAD 或数据库，未做真实服务联调与人工验收。
2026-12-23 [GEOM-024 飞书式编辑轮廓、边框双箭头光标与点击角点改边长](tasks/GEOM-024-feishu-contour-edit.md) 编辑轮廓角点默认拖动改为飞书式自由缩放（`Alt` 在 `pointerdown` 时锁定等比缩放，移除原自由拖单角点模式，`＋` 新插转折点即拖保留）；非矩形自由缩放按被拖顶点相对固定对侧包围盒边的实际投影计算比例，确保凹顶点跟手。鼠标悬停边框显示法线方向双箭头、悬停角点显示斜向双箭头、悬停 `＋` 补点保持十字光标；点击角点高亮相邻两条边尺寸标签，点击标签弹出输入框按 mm 数值（`> 1 mm` 对齐 `geometry-rules.md`）调整边长，使用稳定顶点/边端点 ID 并仅在显式 `rectangleFrame` 下传播对边。PR #141 评审修复已同步 `architecture.md`、`product-requirements.md`、`e2e-space-review.mjs` 与单测。`test-bubble-contour.mjs`（12 组）、前端 `corepack pnpm build`、`e2e-space-rotate-handle.mjs`（模拟 API）及 `git diff --check` 通过；`e2e-space-review.mjs` 仍停在既有基线第 227 行颜色断言（`#dcd2f3` ≠ `#f4c2d4`）。真实后端联调、Java/CAD 与人工业务验收未执行。

2026-12-23 [LAYOUT-060 自动布局方向/靠墙二级联动与对坐主续桌分组](tasks/LAYOUT-060-auto-layout-orientation-wall-and-desk-groups.md) 规则面板新增方向下拉（自动/横排/纵排）与「靠墙」布局下的靠墙位置二级下拉。职员空间「靠墙」重构为按纵排上下墙、横排左右墙的双轴通道切分方案：无中间通道时连续贴墙（方式 B），墙面存在通道时贴通道内侧边缘并提示，且在区块两端提前预留坐人侧椅子净空（对坐/背靠背双侧预留，单排桌背可贴墙/通道）；其他空间靠墙映射保持不变。职员一字桌对坐（桌岛/靠墙/混合）连排贴合时优先两两合并为 `desk-four-hidden-desk-only`（职员四人桌，4 座、配 4 把转椅），落单或受阻回退 `desk-pair-desk-only`（L 型为 `desk-l-pair-desk-only`）；自动分组生成主/续桌关系，落库重映射家具、组与父级 ID，画布预览态支持鼠标框选与整组拖动、展示主/续角标并支持「设为主桌」，预览态拖动松手后重算主续桌分组。前端 `npm run build`、纯函数单测 `test-rule-layouts.mjs`（原 1932/1932 + 扩展 769/769）及 `e2e-auto-layout-rules.mjs`（模拟 API，0 `pageerror`）全部通过；真实后端/数据库联调、Java/CAD、独立 lint/typecheck 与人工业务验收未执行。

2026-12-23 [LAYOUT-008 测试补全与修复](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-23-测试补全与修复)。修复组合旋转/镜像对手动组部分选中的误判，画布预览与 store 共用刚体变换模块；产品组合/锁定写入保留已删除家具的失效记录。新增产品替换流程、组合框选/右键、刚体位置、失效记录与 2D 上锁提示测试；构建、纯函数、选品新断言、白模、手动组和删除模块模拟回归通过，选品完整回归仍停在基线模板 ID 轮换断言。未做真实服务和业务验收。

2026-12-23 [LAYOUT-008 解除组合即时失效](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-23-解除组合即时失效)。径向菜单解除组合后选中集立即收窄为当前家具，拖动只移动当前家具、不再联动原组合成员。构建与选品模拟新增解除组合即时拖动断言通过；完整回归随后停在基线已有的模板 ID 轮换断言。未做真实服务和业务验收。

2026-12-23 [LAYOUT-008 产品组合旋转/镜像联动](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-23-产品组合旋转镜像联动)。组合内任一成员旋转或镜像时，整组按共同包围盒中心整体刚体变换并同步更新，组外家具不受影响；尺寸弹窗、工具栏、3D 白模和角度表单共用 store 入口，预览同步。纯函数、构建和选品模拟产品组合/上锁断言通过；选品完整回归随后停在基线已有的模板 ID 轮换断言。未做真实服务和业务验收。

2026-12-22 [LAYOUT-008 产品上锁](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-22-产品上锁)。径向菜单产品上锁支持单件、多选和组合锁定，按工作区/楼层保存到 localStorage；2D/3D 拖动和 3D 方向键移动被拦截，旋转/缩放/删除保持原行为。纯函数、构建、选品模拟锁定断言及白模回归通过；选品完整回归随后停在基线已有的模板 ID 轮换断言。未做真实服务和业务验收。

2026-12-22 [LAYOUT-008 径向菜单产品替换与产品组合](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-22-径向菜单产品替换与产品组合)。径向菜单支持产品替换自动确认排版并进入手动布局选品，产品组合按浏览器 localStorage 保存多选家具模块，支持整组选中/移动/旋转、追加成员和解除组合。纯函数测试、前端构建、菜单及产品组合模拟断言通过；选品完整回归随后停在基线已有的模板 ID 轮换断言。未做真实服务和业务验收。

2026-12-22 [LAYOUT-008 选品画布家具长按菜单](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-22-选品画布家具长按菜单)。长按家具 1 秒打开固定尺寸紫色菜单，中心可拖动，外圈仅占位。保留左拖家具和右键尺寸编辑。前端构建及菜单模拟断言通过，选品和多选完整回归分别停在基线同样的模板 ID 与「拖动」文案断言。未做真实服务和业务验收。

2026-12-22 合并 PR #133 并修复旋转与等比缩放。旋转绑定按下手柄的空间，切换选中取消手势，小于 3 个屏幕像素时保留轮廓。Shift 拖角启动等比缩放，提示同步更新。前端构建、定向模拟 UI 和主流程通过。[GEOM-023 验证记录](tasks/GEOM-023-space-rotate-handle.md#pr-133-合并评审修复)。

2026-12-22 合并 PR #129 并修复功能分区保存。旧项目改名保留原分区绑定，项目级改名拒绝过期画布提交，重建同名分区后同步当前代次，同名空间重新识别时仅在同一图纸页的原始轮廓唯一匹配时继承手动分区，AI 预览取消后无分区写入。结构保存拒绝停用分区，画布同步过滤旧代次。前端构建、定向模拟 UI 和隔离 PostgreSQL 测试通过，三个全流程脚本在合并基线复现的失败已记录。[SPACE-002 验证记录](tasks/SPACE-002-functional-zone-unification.md#pr-129-合并评审修复)。

2026-12-22 [SPACE-005 文档解析楼层功能分区排序](tasks/SPACE-005-doc-parsed-zone-order.md)。文档解析楼层的自定义功能分区排在内置五类之前，其他区保持最后；房间设置下拉、结构树分组/下拉、全案清单分组一致，非文档解析楼层顺序不变。功能分区/结构/全案清单纯函数测试、`pnpm build` 与 `e2e:space-structure` 通过；真实页面人工核对未执行。

2026-12-22 [SPACE-004 空间编辑功能分区删除入口调整](tasks/SPACE-004-functional-zone-delete-entry.md)。移除空间编辑画布左上角空间属性/功能分区/管理分类块；房间设置功能分区下拉仅在自定义分类右侧显示垃圾桶删除按钮，内置五类无删除按钮；删除分类后分类内空间自动归类回内置「其他区」（含未保存分类本地移除）。前端构建、`e2e:functional-zones` 通过；`e2e:space-settings` 新断言通过后停在既有未校准尺寸断言，`e2e:space-review` 停在既有颜色断言；真实后端与人工验收未执行。

2026-12-22 [SPACE-003 空间结构树与空间编辑同步](tasks/SPACE-003-space-structure-sync.md)。修复重新识别或画布删除空间后结构树残留 `(2)` 副本的问题：画布保存时按绑定 ID/名称复用原结构空间、删除旧绑定残留并保留树内新增待画空间，名称与功能分区按画布对齐；结构树删除已绑定画布的空间会连同画布空间、对象与选品清单行一起删除（共享行拆分，锁定空间拒绝）；文档手画未绑定的规划空间保持保留。新增启动迁移清理旧重复副本并安全对齐绑定空间。后端 `SpaceStructureServiceTest`、`SpaceStructurePostgresTest` 与前端构建、结构/分区纯函数及 `e2e:space-structure`、`e2e:functional-zones`、`e2e:space-dialog-interaction` 通过；全量 Java 除与本改无关的 `LocalCatalogReaderPostgresTest`（本地公共 schema 依赖 `pg_trgm` 无法删除扩展）外通过；真实后端/数据库联调与人工验收未执行。

2026-12-22 [PR #135 多边形泡泡图复审修复](tasks/GEOM-016-layout-boundary.md#2026-12-22-pr-135-复审修复)。双击退点仅改变草稿，撤点结束当前顶点拖动，越界加点在两个画布立即拒绝。

2026-12-22 本地 `main` 合入 PR #132 并修复 [SE-R08 三项复审问题](tasks/SE-R08-fire-clearance.md#2026-12-22-pr-132-复审修复)。净空变化后旧 Plan 可作为待复核草稿切入，办公转椅通用居中和网格可使用净空内位置，事务忙时设施标注提示重试。前端构建、9 个纯函数入口、Chromium 模拟专项及隔离 PostgreSQL Java 全量通过，真实浏览器联调和人工业务验收待执行。

2026-12-22 [RECOG-016 图纸识别模型切换](tasks/RECOG-016-drawing-model-selection.md)。项目总览为 CAD 截图和 PDF 提供 Qwen3-VL-Plus、Gemini 4 Neon、GPT-6.2 Sol 选择。后台任务固定模型并复用选页、底图、房名定位、墙线校正与尺寸校准，结果记录模型信息。前端构建、识别与覆盖模拟回归、Java 全量通过。隔离库中同一合成双房间图的 PNG/PDF 共六次供应商调用均完成。Qwen PDF 尺寸参考不足。真实业务图纸尚待验收。本机后端已更新。

2026-12-21 [PR #123 复审修复](tasks/UPLOAD-007-overwrite-zones-on-recognition.md#2026-12-21-pr-123-复审修复)。识别启动独立记录任务，总览和画布共用受版本保护的覆盖事务。重新确认按远端最新画布核验房间锁定并保留楼层备注。换图后刷新仍可撤销恢复原图和原设计，历史描摹稿可确认替换。前端构建、模拟专项及隔离 PostgreSQL 验证通过。

2026-12-21 本地 `main` 合入效果图与白模、[项目空间规划](tasks/WORKSPACE-008-project-space-plan.md)及配套配置、文档和画布缩放。保留主线自定义分类与净高、独立门洞和 L 型对桌侧翼规则。前端生产构建、白模和家具 3D 纯函数、项目楼层、白模、效果图预览、方案出图入口和主工作流模拟回归通过，滚轮缩放上下限也已单独复测。隔离 PostgreSQL 上 Java 全量 1,094 项通过。前后端已重启并验证本地 HTTP。全套模拟冒烟仍停在空间选择工具的旧提示文案断言。

2026-12-21 [SE-R08 消防净空禁放规则与贯通校验](tasks/SE-R08-fire-clearance.md) 消防设施新增人工确认净空字段 `clearanceConfirmed`：仅确认且正数净空对非座椅类受限家具构成禁放硬规则，可移动座椅允许；历史提示型（存量净空未确认）与无可信尺寸仅提示不阻断，新建设施不再自动写入 300mm。手动放置、自动排版（通用/自适应/规则/组合与混合）与后端确认贯通同一规则；确认净空的值/位置或状态变化会使本空间已确认排版失效并提示待复核，属性卡明确显示「已确认 / 历史提示型 / 未设置可信净空尺寸」。验证：`test:fire-clearance`、相关前端纯函数测试与 `pnpm build` 通过，Java 全量 1065 项（0 失败、0 错误、137 跳过）通过；浏览器 UI 回归、真实后端/数据库联调与人工业务验收待补。

2026-12-22 将远程 `origin/main`（`39536508`）合入 `zwx/fix-paopao-polygon`，解决 1 处冲突：`docs/status.md` 两侧进度条目并存保留并去除重复的「旧版项目分类兼容」条目。验证通过：前端 `pnpm build`、`test:layout-regions`（30 组）、`test:rule-layouts`（1932/1932）、`e2e:annotation-polygon` 与 `git diff --check`；真实后端/数据库、Java/CAD、`e2e:workflows` 与人工业务验收未执行。

2026-12-22 [GEOM-016 两个页面统一多边形泡泡图草稿](tasks/GEOM-016-layout-boundary.md#2026-12-22-两个页面统一多边形泡泡图草稿)。空间核对与产品选型共用最近边插点、8px 顶点命中、3px 拖拽阈值、即时非法轮廓保护和精确撤点；新增（含第三点）与拖动均经几何规则拒绝非法轮廓并提示失败原因，顶点越出当前空间时恢复本次按下点位、结束拖动并复用现有越界提示，回退后可继续拖动；创建和重绘中的 Ctrl+Z 只撤回上一个草稿点，不触发全局撤销，完成后恢复全局撤销。产品页新建/重绘补齐闭合预览、顶点光标与操作条；锁定/只读与 pointercancel/窗口失焦清理或结束草稿，平移光标优先于顶点光标。前端构建、30 组布置区/11 组轮廓纯逻辑、新增双画布聚焦模拟 UI 和工作流回归通过；完整布置区与空间核对脚本分别停在既有旧弹层选择器和旧新建房间描点断言（main 同文），未计通过。功能提交位于任务分支 `zwx/fix-paopao-polygon`，评审补测与文档在工作区；未推送或部署。真实账号/后端/数据库及人工业务验收未执行。
2026-12-21 [GEOM-023 空间旋转手柄与轮廓编辑条收口](tasks/GEOM-023-space-rotate-handle.md) 删除空间编辑页导航栏下方的紫色轮廓编辑条（锁定比例勾选 + 数值旋转表单），旋转改为飞书式画布手柄：选中空间右下角常显双向弧形箭头、四角与可见图标均支持旋转热区（hover 显示箭头），拖拽绕包围盒中心旋转，默认自由角度、Shift 按 15° 步进、仅可编辑单选时显示，拖拽实时预览并附角度气泡、松手经几何守卫落库、Esc 取消；锁定比例只认 Shift。旋转中心贯通轮廓/建筑约束/泡泡图/设施。前端构建、`test-layout-facilities`、`test-auto-layout`、`e2e-geometry-content-guard` 两处拖拽旋转断言通过；`e2e-geometry-content-guard` 后续校准场景、`e2e-smoke` 选择工具提示文案断言与 `e2e-space-review` 第 798 段 `[data-resize-handle]` 均停在无关既有问题，详见任务记录。真实后端、Java/CAD、统一 CI 与人工验收未执行。
2026-12-21 [LAYOUT-059 自动布局与规则排版优化](tasks/LAYOUT-059-auto-layout-rule-panel.md) 右侧栏旧版「方案一」9 宫格替换为规则排版入口，点击切换为仅显示规则排版的子视图（默认 `360px` 适配笔记本与大屏、带 `← 返回`）；进入房间默认展开「自动布局」，房间内导航栏接入已有「测距」工具（`tool-measure`）。职员空间移除重复的「弧形 L 桌」与 4 个休闲模块组合，默认 `工位+椅` 并生成独立办公转椅（`chair-office`），修正 `背靠背` 排布旋转朝向；所有家具下拉/弹窗去重为无示意椅单桌模板（`*-desk-only`，保留参考草稿兼容），去掉规则面板桌类图标小椅子。修复桌岛沿墙补位参与评分与外排净空裁切导致的容量倒挂（`16000 × 10000` 实测 `266` 组倒挂由 `10` 降为 `0`），并锁定三档主朝向避免切档整屋旋转 90°。前端构建、`test-rule-layouts.mjs`（1932/1932 含桌岛单调性与带椅/无椅断言）、`e2e-auto-layout-rules.mjs` 及相关纯函数测试通过；真实后端、Java/CAD、`e2e:workflows` 与人工业务验收未执行。

2026-12-21 将远程 `origin/main`（`a091f60d`）合入 `zwx/feat-Create-Strategy`，解决 2 处冲突：`docs/status.md` 两侧进度条目并存保留；`e2e-workflows.mjs` 保留当前分支旧图纸页下线后的重定向与无手动绘图入口断言，并采用主线含「产品画布」的 6 项顶部导航断言。验证通过：前端 `pnpm build`、纯函数测试（`test:space-categories`、`test:space-structure`、`test:layout-planning`、`test:space-boolean`）、模拟 UI 回归（`e2e:topbar-nav`、`e2e:workflows`，本地开发服务上以 `BASE_URL=http://localhost:3000` 运行）、Java 全量测试（1,069 项，0 失败、0 错误、138 项跳过）与 `git diff --check`；真实后端/数据库联调与人工验收未执行。

2026-12-21 [旧版项目分类兼容](tasks/SPACE-001-room-settings-panel.md#2026-12-21-旧版项目分类兼容)。当前分类管理可读取旧版画布、草稿和模板上的分类名称及代次，项目候选覆盖各楼层。旧版数据库允许新建分类使用空代次。

2026-12-21 将远程 `origin/main`（`5320ab57`）合入 `zwx/feat-Create-Strategy`，解决 2 处冲突：`docs/status.md` 两侧进度条目并存保留；`e2e-space-structure.mjs` 保留主线新增的 `tool-sketch` 激活等待断言。前端 `pnpm build`、相关纯函数测试（`test:space-structure`、`test:split-reassign`、`test:cart-line-reduction`、`test:proposal-zone-grouping`、`test:zone-content-clear`）与 Java 全量测试（1,061 项，0 失败、0 错误、136 项跳过）通过；UI 模拟回归、真实后端/数据库联调与人工验收未执行。

2026-12-18 [UPLOAD-004 画布缓存只保护未同步草稿](tasks/UPLOAD-004-canvas-entry-guard.md#2026-12-18-已同步本地缓存可被远端新版本更新)。修复其他浏览器换图并保存后，旧浏览器刷新仍显示旧图纸/旧房间的问题：画布初始化不再以“本地图纸 ID 不在远端”阻断整份远端画布，改为持久化服务端确认修订号并只在本地确有未同步草稿（本地修订大于已确认修订或领先远端）时保护本地缓存；服务端保存路径与模块选品写回同步确认修订号。新增 `canvasCacheSync` 纯函数测试并扩展 `e2e:canvas-entry-guard` 覆盖已同步缓存采纳远端新版本与未同步草稿保护。实际通过：`pnpm build`、`pnpm test:canvas-cache-sync`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:overview-upload`、`pnpm e2e:workflows`、`pnpm test:product-application-state`；均为模拟 API，未做真实后端/数据库联调、人工验收或独立 lint/typecheck。

2026-12-18 [UPLOAD-007 覆盖识别撤销恢复图纸绑定与旧设计](tasks/UPLOAD-007-overwrite-zones-on-recognition.md)。修复覆盖识别后撤销、重新进入画布又被新识别结果覆盖的问题：撤销/重做快照新增图纸绑定 `files`，保存/恢复时与空间、家具、选品、旧 `floorPlan` 一起提交到本地与远端，使撤销后图纸 `analysisId`/`appliedAnalysisId`、旧识别记录和旧设计一致，画布入口不再重复请求或导入新结果；识别开始前通过任务持久化覆盖前图纸绑定，上传替换旧图纸时原图暂存 `floorFileBackups` 备份表，覆盖成功后转回 `floorFiles` 供撤销恢复，当前楼层文件表在上传后仍只含当前图纸。验证通过：`pnpm build`、`pnpm e2e:overwrite-recognition`（新增撤销/重做同步绑定、替换旧图纸撤销恢复原图与旧设计、重新进入画布不重复导入断言）、`pnpm e2e:vision`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:overview-upload`、`pnpm e2e:workflows`、`git diff --check`；均为模拟 API，未做真实后端数据库联调与人工验收。

2026-12-18 [UPLOAD-007 覆盖识别重试前的画布内容基线校验](tasks/UPLOAD-007-overwrite-zones-on-recognition.md)。修复覆盖保存失败后刷新自动重试可能删除同事新房间的问题：确认覆盖时记录画布内容基线（对象、购物车、图纸身份，剔除服务端维护字段）并随 `sessionStorage` 任务保存；`applyOverwriteRecognition`/阶段后确认提交前先落盘本地待存改动，再读取最新远端画布与购物车比对基线，一致才用最新远端修订号作为 `expectedCanvasRevision` 提交事务；内容变化或服务端 409 冲突时停止自动覆盖、保留旧设计与任务绑定并重新弹窗提示，用户再次显式确认且期间远端未再变化才提交。新增模拟 API 回归场景：同事保存新房间后刷新不自动提交、重新确认后才覆盖；阶段后确认期间远端变化首次点击仅提示冲突。通过：`pnpm build`、`pnpm e2e:overwrite-recognition`、`pnpm e2e:overview-upload`、`pnpm e2e:vision`、`pnpm e2e:canvas-entry-guard`、`git diff --check`。均为模拟 API 回归，未做真实后端数据库联调与人工验收；普通自动保存的相等修订覆盖属既有并发限制，本次未改。

2026-12-18 [UPLOAD-007/UPLOAD-004 识别覆盖边界修复与回归补全](tasks/UPLOAD-007-overwrite-zones-on-recognition.md)。对照任务验收修复：① 存在已锁定空间时在入口与 composable 双重拒绝清空（提示先解锁），不调用分析接口；② `recognizeFile` 记录旧 `analysisId`/页码，覆盖确认与阶段后确认分支在提交成功前保留 sessionStorage 任务，保存失败或刷新后可自动重试，成功后才清除；阶段后取消恢复旧绑定与页码；③ 画布入口按任务分析标识覆盖可能落后的旧绑定，覆盖应用成功在 watch 重跑前无条件清任务；提取 `recognizeDisabled` 消除面板/总览重复禁用逻辑；修正主线合并后的旧文案与「新建房间」弹窗提示。新增模拟 API 回归 `e2e:overwrite-recognition` 并修复合并主线 PR #110 影响的 `e2e:canvas-entry-guard`、`e2e:project-floors`、`e2e:space-structure` 选择器/编号断言。实际通过（最终构建）：`pnpm build`、`test:drawing-context`、`test:cart-line-reduction`、`test:zone-content-clear`、`test:space-structure`、`test:space-boolean`、`test:layout-references`、`e2e:overwrite-recognition`、`e2e:canvas-entry-guard`、`e2e:project-floors`、`e2e:space-structure`、`e2e:overview-upload`、`e2e:vision`、`e2e:project-create-overview`、`e2e:project-refresh`、`e2e:workspace-isolation`、`e2e:space-review-race`、`e2e:floor-references`、`e2e:sidebar-collapse`、`e2e:project-status`、`e2e:workflows`（并行批量运行曾出现规格尺寸断言竞态，单独重跑通过）。任务文档 `UPLOAD-004/005/006/007` 已按模板补全页头与验收/决策/验证/交付结构；`docs/README.md`、`frontend/README.md`、`docs/architecture.md`、`docs/product-requirements.md` 同步。所有 UI 均为拦截 API 的 Chromium headless 模拟，未执行真实后端/数据库联调、真实识别样本、人工业务验收、Java/CAD 测试与独立 lint/typecheck/CI；`git diff --check` 通过。

2026-12-18 将远程 `origin/main`（`abe138f9`，PR #110/#120/#121/#122 等）合入 `zwx/feat-Create-Strategy`，解决 4 处冲突：`docs/status.md` 两侧进度条目并存保留；`SpaceReview.vue` 保留当前分支的 `projectOverviewRoute` 与空间模板弹窗导入；`project-bench.vue` 保留已下线旧图纸识别页的当前分支结构；`office.ts` 同时保留 `replaceFloorWithRecognition`、`commitCanvasCart` 的 `forceOverview` 选项与主线 `prepare` 返回 `null` 的守卫。前端 `pnpm build` 通过；UI 模拟回归、Java/CAD 测试与人工验收未执行。

2026-12-18 [UPLOAD-007/UPLOAD-004 识别前覆盖确认与识别中画布入口](tasks/UPLOAD-007-overwrite-zones-on-recognition.md)。项目总览点击「识别图纸」时，如当前楼层画布已有空间，在识别开始前弹窗询问是否全部删除并使用最新识别结果：清空会开始识别并在完成后一次性删除当前楼层全部空间及其中家具、泡泡图、设施、购物车等内容再应用最新识别结果；取消不开始识别且不改动画布。识别进行中进入 `/canvas` 只显示当前图纸识别状态（`drawing-entry` + 进度轮询）而不渲染画布，支持 sessionStorage 任务回填识别标识；识别完成后未确认覆盖仍保留原设计。新增 `replaceFloorWithRecognition` 走画布与选品事务并保留撤销快照，存在已锁定空间时拒绝清空。验证：`pnpm build`、`pnpm e2e:overview-upload`（识别前确认/取消断言与识别中画布状态断言）、`pnpm e2e:vision`、`pnpm e2e:canvas-entry-guard`、`pnpm e2e:workflows`、`pnpm test:drawing-context`、`pnpm test:cart-line-reduction`、`pnpm test:zone-content-clear` 通过；均为模拟 API，未做真实后端/数据库联调与人工验收。

2026-12-18 [UPLOAD-006 测试补全与旧图纸识别页脚本退役](tasks/UPLOAD-006-project-create-overview-and-retire-drawing-page.md)。围绕本分支 `79dff65d`（新建项目侧栏精简）、`d0e5362f`（楼层参考图空状态布局）、`69f9144f`（总览入口与本地底图）完成模拟 UI 回归与文档同步：修复受影响的 `e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:workspace-isolation`、`e2e:project-refresh`、`e2e:admin-audit`、`e2e:space-structure`、`e2e:space-review-race`、`e2e:project-floors`、`e2e:floor-references`（新增空状态布局断言）等脚本；`e2e:vision` 改为项目总览上传校验；退役仅覆盖已删除旧图纸页的 `e2e:drawing-entry`、`e2e:drawing-trace`、`e2e:recognition-progress`、`e2e:upload-hmr` 并从 `package.json` 移除入口；新增 `test:drawing-context` 纯函数用例。实际通过：`pnpm build`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:project-floors`、`e2e:overview-upload`、`e2e:canvas-entry-guard`、`e2e:project-create-overview`、`e2e:project-permissions`、`e2e:project-teams`、`e2e:requirements-entry`、`e2e:workspace-isolation`、`e2e:project-refresh`、`e2e:admin-audit`、`e2e:space-structure`、`e2e:space-review-race`、`e2e:floor-references`、`e2e:vision`、`e2e:topbar-nav`、`e2e:batch-delete`、`e2e:project-status`、`e2e:sidebar-collapse`、`e2e:review-measure`、`e2e:scheme-render-entries`、`test:drawing-context`，均为拦截 API 的 Chromium headless 模拟回归，不代表真实后端、真实图纸/AI 或人工验收。既有失败未计为通过：`e2e:space-review` 停在基线同样的「去校准」旧按钮断言，`e2e:product-scheme` 停在模板 ID 轮换断言，`e2e:module-recommendations` 等待不存在的 `#canvas-selection-help`；未执行 Java/CAD 测试、独立 lint/typecheck 与统一 CI。文档同步更新 `docs/README.md`、`frontend/README.md`、`docs/product-requirements.md`、`docs/architecture.md`、`PROJECT-007`、`WORKSPACE-003`、`UPLOAD-004/006` 的任务与验证记录；审查发现的本地底图比例校准与旧画布合并保护风险待后续处理。

2026-12-18 [UPLOAD-006 创建项目进入总览并下线旧图纸识别页](tasks/UPLOAD-006-project-create-overview-and-retire-drawing-page.md)。创建项目成功后进入首个楼层的 `?view=overview&floorId=…` 项目总览；删除旧 `?floorId=…` / `?view=drawing` 图纸识别页及无调用方法，旧地址重定向到同楼层总览或项目列表。前端构建、新增 `e2e:project-create-overview` 与 `e2e:overview-upload` 通过；`e2e:project-floors` 停在既有已移除「客户需求」输入框断言，真实后端与人工验收未执行。

2026-12-18 [UPLOAD-005 未识别上传图片的画布底图](tasks/UPLOAD-005-canvas-local-underlay.md)。已识别/描摹沿用方案底图；仅上传图片未识别时画布读取 IndexedDB 本地上传原图作底图并可继续画区；未上传图片不显示底图。前端构建与扩展后的 `e2e:canvas-entry-guard` 通过，未执行真实后端联调与人工验收。

2026-12-18 [UPLOAD-004 仅上传未识别时的画布入口与楼层匹配](tasks/UPLOAD-004-canvas-entry-guard.md)。上传新图纸推进本地画布修订并阻止未同步的本地图纸被旧远端画布覆盖；仅上传未识别时直接显示画布并保留已有空间与方案编辑；`/canvas` 增加 `floorId` 与当前楼层一致性校验，避免任意楼层值在加载或重定向期间渲染画布。前端构建、新增 `e2e:canvas-entry-guard`、`git diff --check` 通过；既有图纸入口、上传、楼层、复核竞态、审计脚本因当前分支 UI 文案/结构差异停在无关的旧断言或选择器。真实后端联调与人工验收未执行。

2026-12-21 [SPACE-002 功能分区统一](tasks/SPACE-002-functional-zone-unification.md) 空间编辑「自定义分类」改名「功能分区」并移除沿用原分类，固定办公区/会议区/接待区/后勤区/其他区五类，支持项目级自定义功能分区（重名内置或已有自定义时提示换个名字）。识别完成后由大模型自动匹配五类，失败/超时/非法值落其他区；手动选择不被自动识别覆盖，手动画和未识别默认其他区。图二房间信息显示功能分区；图三不显示项目级功能分区管理面板，恢复为楼层下按功能分区树状分组（新增自定义功能分区空分组也展示），每层「＋新增功能分区」与「＋新增空间」并排、每个功能分区下可直接新增空间（内置或已存在重名提示），自定义功能分区支持原地改名并同步房间表/结构/画布（新增后端改名接口），手画空间继承目标空间功能分区；图四标题改功能分区并按功能分区分组且空间仍按楼层。前端纯逻辑、构建、房间设置/功能分区/全案清单/空间结构/弹窗交互/解析分组模拟回归及后端改名 Postgres 定向测试通过；旧识别结果默认不回填功能分区（本地 test3 1F 已做测试数据回填，后续旧项目需重新识别）；真实大模型、真实 PostgreSQL 迁移与联调未执行，旧数据映射待确认。

2026-12-21 [WORKSPACE-011 工作台顶部空间编辑入口守卫](tasks/WORKSPACE-011-requirements-decision-card.md#2026-12-21-工作台顶部空间编辑入口守卫) 项目工作台总览顶部「空间编辑」对有编辑权限的成员先弹「请先完成空间问答」，确认后仅高亮、脉冲并聚焦右下角「直接跳转到空间编辑」按钮和「请点这里」气泡，再点该按钮才打开需求问答卡；只读/审计成员仍直接进入画布。`pnpm build`、`e2e:decision-card`、`e2e:project-status` 通过，真实页面两状态截图核对通过；`e2e:project-floors` 停在既有需求编号断言、`e2e:workflows` reload networkidle 超时，未计为通过。
2026-12-18 [SE-020 从空间编辑进入产品画布](tasks/SE-020-enter-product-canvas.md) 产品画布暂为占位页：整层画布右下角、进入房间选品步骤右下角和顶部导航「产品画布」均跳转到 `/product-canvas`，两处按钮共用同一条样式。顶部导航升至 6 项并同步模拟回归断言。前端构建与 `e2e:topbar-nav` 通过；产品画布实际功能、四态阻断、刷新直达、只读验收和后端正式推荐核验留待后续任务。

2026-12-18 [PR #127 职员桌扩展评审修复](tasks/LAYOUT-058-four-person-desk-module.md#pr-127-合并与评审修复)。自定义桌对向扩展保留两件原规格模块。纵向 L 型对桌改尺寸时，图例、白模及前后端碰撞校验共用对应的侧翼尺寸规则，柜体贴边可摆放，进入桌板占地时拦截。

2026-12-18 [PR #125 拆分空间评审修复](tasks/GEOM-021-space-geometry-content-guard.md#pr-125-合并与评审修复)。清空拆分后的撤销按原房间拆分旧共享选品行，重绑家具并恢复轮廓。确认弹窗限制键盘焦点，旧明细的确认仅刷新清空范围，需再次确认才能提交。

2026-12-18 [PR #126 合并与交互修复](tasks/WORKSPACE-009-space-structure-tree.md#2026-12-18-pr-126-合并与交互修复)。空间结构未就绪时禁用区域确认，读取失败可重试。楼层编辑弹窗只在名称行结束编辑后接受下一次独立 Enter 保存草稿。前端构建、两组纯函数、九项模拟 UI 及 Java 全量 1,050 项通过，Java 跳过 132 项。楼层全套回归与主线在同一旧需求编号断言停止。

2026-12-18 [LAYOUT-058 L桌批量镜像合并与批量变换检查](tasks/LAYOUT-058-four-person-desk-module.md#2026-12-18-l桌批量镜像合并加号固定与批量变换检查) L 桌左右镜像批量扩展按相邻轮廓逐对合并横向职员L型对桌（数量 3 → 2 张对桌，保留同组主续）；扩展加号移除提示浮层并跟随实际添加入口定位，按钮本身保持正向不参与旋转；旋转预览期间所有可扩展模块隐藏加号，提交/放弃后在确认位置恢复；旋转补只读与通道校验；补齐 L 型对桌整组复制/旋转/镜像与四人桌变换断言并修复 L 型对桌 3D `mirrorX` 朝向。前端单测、构建与 `e2e:manual-desk-groups` 通过；`e2e:multi-furniture` 停在既有「拖动」文案基线断言，未计通过。未提交，待用户实测。

2026-12-18 [项目自定义分类管理](tasks/SPACE-001-room-settings-panel.md#2026-12-18-项目自定义分类管理)。空间核对可新增、选用和删除项目级展示分类。删除后房间沿用已保存的标准用途，保留几何和确认状态。前端构建、分类管理及相关模拟浏览器回归通过，启用隔离 PostgreSQL 的 Java 全量测试 1,051 项通过。

2026-12-18 [GEOM-021 拆分空间前内容清空确认](tasks/GEOM-021-space-geometry-content-guard.md#2026-12-18-拆分空间前的内容清空确认) 拆分点选第二个空间后先校验锁定、单位基准、重叠与差集结果，不满足直接提示「无法拆分：…」；任一空间有结构内容时弹确认弹窗按空间列出家具/购物车/障碍/泡泡区/通道/旧禁放区/设施，清空与拆分在同一次画布/购物车事务内完成并支持一次撤销，无内容保持直接拆分。修复共享行数量不足时清空预览未捕获异常。实际通过 `test:split-reassign`、`test:zone-content-clear`、`test:cart-line-reduction`、`test:zone-translation`、`test:space-boolean`、`pnpm build`、`e2e:space-cutouts-and-doors`、`e2e:workflows`、`e2e:zone-move`；`e2e:geometry-content-guard` 与 `e2e:smoke` 仍停在既有脚本断言。真实后端/数据库、Java/CAD、独立 lint/typecheck、统一 CI 与人工业务验收未执行。

2026-12-18 [PR #110 空间工具栏与拆分剔除](tasks/GEOM-014-space-merge-subtract.md#pr-110-合并与验证)。整合全层标注、紧凑工具栏和空间布尔操作。拆分按实际几何重新归属内容，交集剔除在确认后原子保存。保留主线的框选删除、批量改名、标注锁定及通道编辑。产品画布仍为占位入口。
2026-12-18 [PR #120 合并评审修复](tasks/GEOM-022-space-batch-rename.md#pr-120-合并评审修复)。批量改名先校验完整名称，画布与空间树按最终名称原子更新，成功后才显示结果。框选限制在可见画布内，隐藏轮廓时停用，Esc 取消并释放指针。保留 PR #121 直接拖动房间的行为，可从空白处或按住 Shift 从房间内开始框选。

2026-12-18 [PR #121 标注锁定与全选修复](bug-records/BUG-20261218-space-review-lock-delete-move.md#pr-121-合并后修复)。标注锁定时可查看隐藏泡泡图，编辑和会改动标注的历史操作被拦截，家具与报价仍可撤销和恢复。「全选」按可选房间切换为「清空」。前端构建、布置区纯函数以及泡泡图、房间右键、批量删除、通道复制和主工作流模拟回归通过。多选家具在基线与修复版均停在「拖动」文案断言。

2026-12-18 [PR #122 合并与附件预览修复](tasks/WORKSPACE-011-requirements-decision-card.md#2026-12-18-pr-122-合并与附件预览修复)。附件预览保留手工预算及独立的合规、布线要求，金额千位分隔符在预览中保持原样并支持去重。四个新增回归、前端构建及两项模拟 UI 通过。Java 全量重跑 1,045 项、0 失败、129 项跳过。真实模型与人工业务验收未执行。

2026-12-18 [空间编辑锁定删除、选择模式移动与标注锁定](bug-records/BUG-20261218-space-review-lock-delete-move.md) 修复锁定房间仍可被批量删除：`1e514785` 加锁定时遗漏 `ReviewRoomList.vue` 批量勾选/全选/按状态选择/批量删除的锁定守卫，本次补齐并提示、锁定后移出勾选；`SpatialCanvas.vue` 选择模式恢复整间拖动移动（禁缩放不变）；`RoomActionMenu.vue` 锁图标改为状态语义。复查又修两处：`canvas.vue`/`CanvasToolbar.vue` 拆分巡查只读与房间锁定，锁定房间进入后顶部工具栏工具保持可见但禁用（不再消失）；`CanvasBoard.vue` 12 处标注写入函数入口加 `annotationLocked` 守卫，不再依赖清空选中兜底。`pnpm build`、`pnpm e2e:room-context-actions`、`pnpm e2e:batch-delete` 通过；真实账号/后端与人工业务验收待执行，本轮增量未提交。

2026-12-18 [WORKSPACE-011 项目需求问答决策卡](tasks/WORKSPACE-011-requirements-decision-card.md#2026-12-18-决策卡固定-6-题与按钮文案) 答题卡固定 6 题（交期、品质、预算、布局、风格、合规与限制），不再按参考图有无切换第 5 题；末页与修订视图主按钮统一为「完成并进入空间编辑 →」。第 1 批缺陷修复：预算空值/非法工位数卡片内校验拦截、保存中锁定题目区域、至少保留一个空间/招投标子项并由后端拒绝显式空数组、清除残留预算冲突取舍、AI 预抽取失败后再次点击重试。需求录入 AI 解析结论改为与已有需求合并：决策卡已答题目以决策卡为准，其余 AI 要点去重后追加，重复解析不重复追加；需求要点编号统一为 `1. ` 格式。决策卡纯逻辑、前端构建与模拟 API e2e 通过，后端全量 1063 项通过（132 项跳过），真实业务验收未执行。

2026-12-18 [UI-003 设计画布背景与空间内部填充](tasks/UI-003-canvas-zone-fill.md) 单空间设计画布背景改为深灰 `#7B8088`，新增位于底图/轮廓之前的浅灰 `#E0E1E3` 内部填充层（`design-zone-fill`，不拦截指针），轮廓层仅保留描边。新增 `e2e:canvas-zone-fill` 模拟回归；前端构建与 `e2e:delete-modules` 通过，`e2e:room-editing` 停在既有「当前空间待复核确认」提示超时，`e2e:single-space` 停在刷新后设计空间切换器可见性断言（第 144 行）；真实底图视觉与人工验收未执行。

2026-12-17 [PR #118 合并修复](tasks/SPACE-001-room-settings-panel.md#2026-12-17-pr-118-合并修复)。纯展示分类修改保留排版确认，保存后重读模板保留分类与基色，卫生洁具保持 BATHROOM 标准用途。白模和效果图清单都将开口和门窗限制在房间净高内。前端构建、八组纯函数、九套模拟浏览器回归通过，Java 全量重跑 1,037 项、0 失败、129 跳过。完整空间核对在基线同处超时。

2026-12-17 [SPACE-001 房间设置面板](tasks/SPACE-001-room-settings-panel.md) 在 worktree `rsdp-office-space-settings` 的 `hxy/space-settings-panel` 分支实施。画布名称标签升级为「房间设置」：名称可输入下拉（候选取当前楼层已有名称，输入才过滤）、9 项展示分类 +「+」自定义（新增 `displayCategory`，保存时单向同步 `zoneType`，自定义落 `OTHER`）、开间/进深/净高度 mm 输入与 10 mm 步进（不取整、取消不落库）、净高度驱动前端白模与后端效果图引导图墙高。画布、列表、空间树与模板统一按展示分类着色，自定义分类复用功能分区的唯一色分配算法并在创建时把基色持久化到 `displayCategoryColor`（不撞色、不随增删房间变色），待复核红色覆盖与恢复不变；已加入功能分区的房间仍按既有契约优先使用分区色，面板给出提示；旧草稿缺字段只读回退，不自动保存、不改复核状态。前端构建、7 项纯逻辑测试、新增 `e2e:space-settings`（含 768/1024/1600 三档窗口与异形/未校准降级）及 `e2e:white-model` 通过，后端 `RenderPreview*`/`OfficeSpaceReview*` 测试退出码 0。`e2e:space-review` 与 dev/hxy 基线同样停在「去校准」可见性断言，`e2e:templates` 等待主线已删除的「进入家具排版 →」按钮，均为基线既有问题；本次自引入的原生 step 校验拦截保存已修复，见 [BUG-20261217](bug-records/BUG-20261217-room-settings-native-step-validation.md)。真实后端/PostgreSQL 与人工业务验收未执行，未提交、未推送，等待用户实测。

2026-12-17 [PR #117 合并修复](tasks/GEOM-021-building-component-editing.md#2026-12-17-pr-117-合并修复)。门扇镜像和旋转保留原半径，放不下时保留原几何。门洞创建、编辑、画布保存、白模和效果图清单统一 10 mm 下限。柱体复制尊重文本选区和已处理按键。前端构建、五组纯函数与七个模拟浏览器回归通过，Java 全量重跑 1,035 项、0 失败、129 跳过。

2026-12-17 [PR #113 合并修复](tasks/GEOM-021-space-geometry-content-guard.md#2026-12-17-pr-113-合并修复)。无效尺寸不清空家具和选品。几何修改及内容清空在同一次事务中提交，失败或随后切换楼层时均保留原画布与选品。在含 PR #116 的主线上保留只读选择，整体平移在编辑轮廓模式可用。前端构建、五组纯函数、几何专项、空间移动、柱形门洞、房间右键、项目楼层、主工作流与模拟冒烟通过。完整空间核对、建筑标注停在合并预览基线同一断言。真实后端与人工业务验收未执行。

2026-12-17 [PR #116 合并评审修复](tasks/LAYOUT-058-room-context-actions.md#pr-116-合并评审修复)。房间粘贴按当前目录核验新选品，失效时仅保存家具并提示重新选品，源房间历史引用保留。全案清单禁用锁定房间的方案切换，服务端在楼层事务锁内复核。柱形剔除只检查实际相交的房间，涉及锁定房间时整批拦截。前端构建、专项模拟回归和隔离 PostgreSQL 上的 1,035 项 Java 测试通过。

2026-12-17 [选品页职员桌扩展规则修复](bug-records/BUG-20261217-staff-desk-growth-mixed-furniture.md) 修复非职员桌对象导致四种职员桌手柄全局清空的问题，并按最新规则改为单件已选品才关闭扩展、未选品无论是否打开选品页都可扩展。直线、弧形 L、L、Y 均验证已选品无手柄、未选品实际新增；同组混合选品不连坐，store 拦截过期手柄，非职员桌仍参与碰撞。前端构建、职员桌纯函数及长回归、房间右键回归、粘贴/家具轮廓/混合布局测试通过；`e2e:catalog-selection` 既有多个 alert 单一定位失败仍未计为通过。真实业务验收待执行，未提交、未推送。

2026-12-17 [LAYOUT-058 房间右键操作与家具方案粘贴](tasks/LAYOUT-058-room-context-actions.md) 全层选择模式只选中，右键以 48px 纯图标竖条固定目标房间并提供入房、编辑、复制、粘贴、锁定/解锁，删除按钮已移除，格式刷/快捷键仅占位；锁定使用带钥匙孔的闭锁/开锁图标。房间家具、手动组合、相对排版、旋转/镜像和有效选品可跨房间复制；目标房间整组自由拖动、不吸附、保留墙距/净距，右键确认、Esc 取消，不再显示顶部点击操作栏。任意位置可粘贴但不确认排版；保存中冻结拖动、重复右键仅一次事务，家具与报价支持完整撤销/重做，失败不写半份数据。锁定阻止空间、家具、自动排版和方案写入，仍允许查看、复制源和解锁。前端构建、相关纯函数、房间专项模拟浏览器及既有空间批删/Java 测试通过；768/1024/1500px 已做边界断言并留存模拟截图。原开发分支的 UI 验证范围和真实验收状态详见任务记录。
2026-12-17 将远程 `origin/main`（`90cb6291`）合入 `zwx/feat-canvas-Spatial-changes2`，解决 `docs/status.md`、`GEOM-007` 任务文档、`ReviewRoomList.vue`、`SpaceReview.vue`、`e2e-space-review.mjs`、`e2e-workflows.mjs` 共 6 处冲突。进度与任务文档两侧条目并存保留（同时修正 HEAD 侧「导入记录」条目的截断行，以 main 完整行覆盖）；`ReviewRoomList.vue` 同时保留主线 `canBatchDelete` 与本分支 `suppress-warnings` 抑制；`SpaceReview.vue` 的 `pointerUp` 合并主线等比缩放非法终点放弃、`scalePointer` 清理与本分支几何守卫/平移联动；空间列表同时传入 `space-colors` 与 `suppress-warnings`；两个 e2e 脚本以主线顶栏精简后的断言为准，保留本分支事务等待、弹窗文案与 URL 断言并补齐 `advanceTitle` 取值。实际通过前端构建、`test:zone-translation`、`test:space-boolean`（10 项）、`test:bubble-contour`（11 组）及 `git diff --check`；UI 模拟回归、真实后端/数据库、Java/CAD、独立 lint/typecheck 与人工业务验收未执行，合并结果未推送。

2026-12-17 [GEOM-021 两个空间合并强制清空](tasks/GEOM-021-space-geometry-content-guard.md#2026-12-17-两个空间合并强制清空) 合并前有结构内容时按两个空间汇总确认，按钮改为「合并并清空」；确认后清空家具、商品、购物车、障碍、泡泡区、通道和设施，批注、箭头、参考图保留，无待清内容直接合并。修复合并提前改挂购物车导致原子事务前置快照与服务端不一致的问题，改为按两个来源空间 ID 清空；新增两空间完整内容、共享购物车及一次撤销恢复模拟回归。实际通过两项相关纯函数、前端构建、几何内容守卫和主工作流；`e2e:space-review` 仍在既有 `boolean-bar` 旧步骤文案处超时，不记为通过。真实后端/数据库、Java/CAD、独立 lint/typecheck、统一 CI 与人工业务验收未执行，未提交、未推送。

2026-12-16 [GEOM-021 空间边框/面积修改的内容拦截弹窗](tasks/GEOM-021-space-geometry-content-guard.md) 空间核对中修改数值宽深、拉伸/顶点/重描、旋转、合并/相减/柱形剔除及尺寸校准时，对含结构类对象的空间逐行列出「撤销/清空」；清空与几何修改复用同一画布/购物车事务及撤销历史，共享行仅改挂也会同步，失败保留本地几何草稿并提示。补入旧禁放区统计；首次 SOURCE_PAGE→WORLD_MM 校准拒绝留下部分源坐标空间，再次校准按各空间旧比例和当前全局比例换算。实际通过三项相关纯函数、前端构建、几何守卫、空间移动、柱形门洞、建筑障碍、主工作流及模拟冒烟；`e2e:space-review` 修正多项旧断言后仍在 `boolean-bar` 旧步骤文案处超时，按用户要求停止继续测试，不记为通过。真实后端/数据库、Java/CAD、独立 lint/typecheck、统一 CI 与人工业务验收未执行，未提交、未推送。

2026-12-17 [GEOM-021 建筑构件编辑与连续复制](tasks/GEOM-021-building-component-editing.md) 保留原「建筑标注」菜单，柱体仅显示四角手柄并支持数值编辑和 Ctrl/Cmd+C 连续复制；新增独立 `DOOR_OPENING` 墙上开口线，不作为家具避障面积，前后端、白模和效果图 manifest 同源读取。门扇支持半径缩放、空格/按钮旋转 90°、水平/垂直镜像，旋转或镜像失败保留原几何和画布 revision；修复墙角双径向边贴附及墙段端点移动误判。前端生产构建、几何/白模纯函数、建筑构件与斜墙门洞模拟 UI 回归通过，Java 定向 39 项通过。UI 使用模拟 API，真实后端/历史图纸与人工业务验收未执行，独立 lint/typecheck 和统一 CI 未配置。

2026-12-17 PR #115 合并后修复。总览弹窗打开时禁用固定空间编辑入口，三方案标签可在 1100px 下换行。设计侧栏在跨入窄屏或失去指针捕获时恢复页面样式。前端构建、方案槽位与决策卡纯函数测试、三个模拟浏览器回归通过。房间编辑全套在修复版和主线基线的同一待复核提示断言超时。真实业务验收未执行。详见[总览任务](tasks/PROJECT-008-overview-space-batch-actions.md#2026-12-17-pr-115-合并后修复)和[侧栏任务](tasks/UI-002-canvas-panel-resize.md#2026-12-17-pr-115-合并后修复)。

2026-12-17 用户手动精简 `AppTopbar.vue`：移除顶栏设计上下文行（项目/楼层、图纸文件名、「查看空间模板」入口及全案清单侧栏展开把手），顶栏只保留品牌、五项导航、用户信息和管理员巡查徽标；空间模板入口保留在空间核对右栏，全案清单桌面端侧栏进入/刷新默认收起且不再提供展开控件。同步更新 [WORKSPACE-009 顶栏记录](tasks/WORKSPACE-009-overall-plan-topbar.md#2026-12-17-移除顶栏设计上下文行) 与 README 说明，并调整顶栏导航、侧栏折叠、方案报价和主工作流模拟回归断言；`pnpm build`、`e2e:topbar-nav`、`e2e:sidebar-collapse`、`e2e:proposal-quote`、`e2e:workflows`、`e2e:project-floors` 及 `git diff --check` 通过。真实后端联调、真实账号与人工业务验收未执行，未提交。

2026-12-17 将远程 `origin/main`（`5ec5fc90`）合入 `zwx/feat-appearance`，仅 `docs/status.md` 存在冲突（顶部进度条目两侧并存保留）。保留主线泡泡图与轮廓编辑修复（等比点击、正圆圆心、重绘草稿），同时保留当前分支外观功能。前端生产构建通过；`test:bubble-contour` 11 组、`test:layout-regions` 24 组、`test:space-boolean` 10 项纯函数断言通过。UI 模拟回归、Java/CAD 测试与人工验收未执行，未推送。

2026-12-17 [PR #114 泡泡图与轮廓编辑合并修复](tasks/GEOM-016-layout-boundary.md#pr-114-合并修复) Ctrl/Cmd 单击、微动和拖回起点保留轮廓坐标、画布修订、撤销记录及排版确认。正圆拖边与拖角固定圆心，多边形绘制和重绘可用 Backspace 撤回最后一点。前端构建、四组纯函数、空间核对/泡泡图/白模/主工作流模拟回归通过。MOCK 冒烟仍停在主线已有的「选择 / 缩放」控件断言。

2026-12-17 将远程 `origin/main`（`7b349b9e`）合入 `zwx/feat-appearance`，解决数据库迁移、进度文档、应用侧栏、项目总览和项目楼层回归脚本 5 处冲突。保留主线空间结构树、需求决策卡与手动桌组能力，同时保留当前分支顶栏账号入口、固定空间编辑入口、Plan C 和空间批删。前端生产构建、项目楼层/顶部导航/侧栏折叠模拟回归通过；Java 全量 1030 项，0 失败、0 错误、131 项数据库环境门控跳过。真实 PostgreSQL 迁移、真实账号与人工业务验收未执行，本次未推送。

2026-12-17 [PR #112 项目需求决策卡](tasks/WORKSPACE-011-requirements-decision-card.md#2026-12-17-pr-112-合并修复) 已整合楼层结构与需求总结变更。答题卡保存校验 EDIT 和需求修订，答案与正文原子写入。保留未匹配的原文，快捷红线与详细合规共用状态。隔离 PostgreSQL Java 全量 1028 项，0 失败、7 跳过。前端构建、决策卡、项目楼层、空间结构及需求录入专项通过。真实模型与人工验收待执行。

2026-12-17 [PR #114 合并 main 与冲突回归](https://github.com/Chen-Minghuan/rsdp-office/pull/114) 将 `upstream/main`（`2303f3e1`）合入 `hxy/bubble`，解决 8 个冲突文件。保留主线测距、多选、空间树配色、原子删除和顶部导航，同时保留本分支四种泡泡图、独立样式、多边形重绘、任意多边形等比缩放及简洁选中轮廓；多选 computed 接入后的重绘/边线选中赋值同步修正。回归脚本适配批量删除事务、原子撤销、空间相减默认模式、管理员侧栏和明确房间间距，未放宽功能断言。生产构建、泡泡图/布置区/空间布尔/白模/对象测距 5 项纯函数，以及 `e2e:layout-regions`、`e2e:space-review`、`e2e:white-model` 和隔离生产服务 `e2e:workflows` 通过；`git diff --check` 通过。真实后端/PostgreSQL、人工业务验收、Java/CAD、独立 lint/typecheck 与统一 CI 未执行；合并结果尚未推送。

2026-12-17 [GEOM-016 四种形状切换与多边形重绘](tasks/GEOM-016-layout-boundary.md#2026-12-17-四种形状切换与多边形重绘) 多边形与无 shape 旧区域均显示形状按钮，弹层改为四个纯图标，多边形统一阶梯折线图标。多边形转标准形状按实际轮廓包围盒原地转换；标准形状选多边形则隐藏旧图、显示手指并进入当前 regionId 的逐点重绘，Esc 恢复、完成才替换，其他泡泡图不拦截取点。普通选中空间仅显示实际轮廓实线加粗，虚线框和小方块透明，既有缩放热区不变。构建、11 组泡泡图纯函数、泡泡图/空间核对/白模模拟 UI 及生产构建主工作流通过；缺陷记录见 [BUG-20261217](bug-records/BUG-20261217-region-shape-redraw.md)。真实数据库与人工验收未执行，未提交、推送或部署。

2026-12-17 [GEOM-016 九色色板与工具栏精简](tasks/GEOM-016-layout-boundary.md#2026-12-17-九色色板与工具栏精简) 填充/边框统一为黑白与彩虹七色，移除两个自定义取色器和泡泡图添加家具加号；右侧「手动布局」主入口及实际添加家具能力不变。两种滑杆明确区分填充/线条不透明度，旧合法颜色不迁移。空间核对补充默认、Esc、退出按钮和空白退出时顶点/补点零残留回归。前端构建、完整泡泡图与空间核对模拟 UI、生产构建主工作流通过；真实后端/PostgreSQL、人工业务验收、Java/CAD、独立 lint/typecheck 与统一 CI 未执行，未提交、推送或部署，等待用户实测。

2026-12-16 [GEOM-016 泡泡图样式与边线拖拽](tasks/GEOM-016-layout-boundary.md#2026-12-16-填充边框透明度描边粗细与边线拖拽续) / [GEOM-007 任意多边形等比缩放与即时提示](tasks/GEOM-007-free-contour-transform.md#2026-12-16-任意多边形等比缩放与即时角点提示续) 已完成本轮前端续改。泡泡图新增填充/边框独立透明度、实线虚线、1–12px 屏幕像素描边；标准矩形/圆角/正圆支持拖边固定对边、正圆绕中心等比；样式只影响二维、不失效排版，白模统一材质。空间轮廓矩形继续固定对角，任意凹多边形改为包围盒中心固定等比，普通拖顶点仍单点吸附，零缩放/翻转/非法终点不提交；角点原生 tooltip 换成即时两行提示，Ctrl/Cmd 下所有多边形顶点高亮并显示方向光标。前端构建、`test:bubble-contour` 11 组、`test:layout-regions` 24 组、`test:space-boolean` 10 项及白模纯函数通过；`e2e:layout-regions`、`e2e:space-review`、`e2e:white-model` 及隔离生产服务的 `e2e:workflows` 通过，浮层完成 768/1024/1600 px 三档边界与窄屏内部滚动断言。真实后端/PostgreSQL、人工业务验收、Java/CAD、独立 lint/typecheck 与统一 CI 未执行；当前在 `hxy/bubble`，未提交、推送或部署，等待用户实测。

2026-12-16 [FLOW-009 空间编辑入房与方案回归](tasks/FLOW-009-room-editing-regressions.md) 合入 PR #106，在房间右侧栏恢复方案切换、新建 Plan B 和清空选品。项目清单允许确认边界重叠的空间。原图摆位只核验当前房间，切换到待复核的房间时显示原因。前端构建、四项模拟 API 专项和 Java 全量重跑通过。三个既有 UI 脚本停在旧控件断言，详见任务记录。
2026-12-17 [RENDER-022 材质精修样图](tasks/RENDER-022-qwen-preserve-layout.md#材质精修样图) 沿用「手动空间 9」第 433 版尺寸和位置，依据所选商品照片搭建带材质的七桌底图。Qwen Image 3.0 单图精修成功。人工核对两排各三张职员桌及一张主管桌，前排独立桌面、分缝、柜体和斜腿可见。整图与局部视觉审核仍有误判。本次为样图复测。

2026-12-17 [RENDER-022 Qwen 保留排版](tasks/RENDER-022-qwen-preserve-layout.md) 接入固定机位、实例编号图与盲审逐件核对。用「手动空间 9」第 433 版七桌和真实 Qwen 实测。新审核识别旧图前排残桌，真生图仍会合并，审核失败时以已保存的 3D 几何和 AI 色调给出完整排版预览。前排三桌分缝与支撑已目视核对。本机更新，Java、前端构建及两项模拟 UI 回归通过。

2026-12-17 `codex/render-decor-preview` 快进至远程 `main` 的 `2303f3e1`。恢复本地改动时解决 8 处冲突，接入主线空间结构树和独立成员管理入口，保留本地空间规划与自定义分类，并同步白模测试的 Y 型桌几何依赖。前端生产构建、项目楼层、空间结构、自定义分类、效果图预览和批量删除模拟 UI 通过。隔离 PostgreSQL 上关闭本机后台商品同步后，Java 全量 1022 项通过。主工作流与模拟冒烟仍停在主线既有旧控件断言。

2026-12-17 [PR #107 合并后修复](tasks/WORKSPACE-009-space-structure-tree.md#2026-12-17-pr-107-合并后修复) 统一空间树与画布的楼层锁顺序和过期写入校验。已绑定空间走画布删除事务，解绑后可删除树节点，同批删除与同名替换可保存。清空后的空间模式跨重复迁移保留。恢复右栏空间树配色与独立成员管理入口。隔离 PostgreSQL Java 999 项通过，前端构建及相关模拟专项通过。主工作流、冒烟和房间编辑仍停在主线基线同一断言，真实模型与人工业务验收待执行。

2026-12-17 [PR #111 后续修复](tasks/LAYOUT-057-manual-desk-groups.md#2026-12-17-pr-111-后续修复) 组合排版按座位数确认人数，固定套数按组合内家具件数。拖动后同步解除断开的手动桌缝、重算主续并恢复空出的 Y 臂扩展。工具栏与快捷键的部分复制均使副本脱组。前端构建、四组纯函数、模拟浏览器专项和 Java 排版确认 35 项通过。真实业务联调与人工验收待执行。

2026-12-16 [WORKSPACE-011 项目需求问答决策卡](tasks/WORKSPACE-011-requirements-decision-card.md) 总览页「直接跳转到空间编辑」打开全宽需求问答：5 题始终全部出现，无答案题在前、AI 有答案题在后并预选（用户可改），预填只按当前项目需求 AI 分析结果；AI 在需求出现/变更后后台预抽取，点击最多等 10 秒，失败或超时直接打开 5 题空白答题卡。Java 全量测试、前端构建、纯逻辑与决策卡 e2e 模拟通过；真实模型、真实 PostgreSQL 与既有 UI 回归未执行。

2026-12-17 [FLOW-010 房间方案 Plan C](tasks/FLOW-010-plan-c.md) 房间方案最多支持 Plan A/B/C 三种：按 A→B→C 顺序创建并复制当前方案，创建 Plan C 后隐藏添加按钮；后端槽位映射兼容旧数据并扩展约束，画布、全案清单空间详情/待确认横幅/预检查及项目总览方案列均支持 Plan C。前端构建、Java 946 项（0 失败、0 错误、126 项数据库环境门控跳过）、槽位纯函数及独立三槽模拟 UI 通过。完整产品方案套件仍在 main 可复现的模板 ID 断言处失败；工作流/冒烟仍停在旧控件断言。真实 PostgreSQL 迁移与人工业务验收未执行。

2026-12-17 [PROJECT-008 项目总览空间选择与批删](tasks/PROJECT-008-overview-space-batch-actions.md) 房间进度表支持整行/复选框选择、当前筛选全选、取消与原子批删，空间编辑入口固定在视口右下角。项目楼层模拟回归新增选择、批删、撤销和悬浮边界并通过；真实数据库与人工验收未执行。

2026-12-17 [UI-002 空间核对与设计侧栏拖宽](tasks/UI-002-canvas-panel-resize.md) 两处右栏支持指针与键盘调宽、视口边界及窄屏适配；批量删除与房间编辑模拟回归新增拖宽断言并通过。空间核对批删按钮恢复为始终渲染、不可用时禁用。

2026-12-16 顶部导航在「全案清单」右侧新增用户信息，复用原账号菜单的收藏、报价、个人中心、工作区账号和退出登录等权限入口；顶栏浮层向下右对齐展开，侧栏用户入口已移除，窄屏用户信息与导航分行。12 月 17 日审查恢复被一并误删的项目/楼层上下文、图纸文件名、空间模板入口和项目导航展开把手；前端构建、顶部导航、账号中心、项目楼层与侧栏折叠模拟回归通过，真实账号业务验收未执行。

2026-12-16 侧栏移除「导入记录」入口（普通账号与数据录入员均不显示），/products/import-records 路由保留；顶部导航与相关模拟回归同步更新并通过，工作流/冒烟旧断言漂移同前。

2026-12-16 [WORKSPACE-009 顶部导航图标化与提案册入口](tasks/WORKSPACE-009-overall-plan-topbar.md) 顶部导航改为图标在上、文字在下，普通账号按「产品库 → 项目工作台 → 空间编辑 → 提案册 → 全案清单」排序，新增提案册占位页，原项目清单相关页面/提示/测试文案统一改名全案清单；数据录入员顶部只保留产品库、登录默认落到产品库，本地商品管理仍从产品库进入。前端构建、顶部导航/数据录入员/侧栏折叠/报价模拟回归、选品纯函数与后端编译通过；真实业务验收未执行。

2026-12-16 [LAYOUT-057 职员桌手动成组摆放](tasks/LAYOUT-057-manual-desk-groups.md) 手动职员桌目录定稿为直线、弧形 L、L、Y 四款，旧屏风实例只读兼容。直线/L 支持同排、对桌和完整组矩阵；L「+」默认镜像并可切换同向，各方向支持批量，对桌后仍按实际轮廓保留各件后续扩展入口，新增件独立建单元；Y 臂及直线链末端可选直线对桌或 Y 型桌并填写数量，新增 Y 的已连接臂关闭、剩余臂开放；目录上下共边放置自动识别 pair 单元；扩展弹层删除说明并将数量、取消、新增同行；L 对桌每件补齐逐件复制入口，显式子集拖动不再带动整组，桌间净距始终不自动显示，L/Y 弹层仅保留选项、数量和操作按钮，选项选中态为主紫色白字；直线上下对桌与 Y 同组双桌均沿实际拼缝镜像，直线左右仍保持同向，L 按点击边逐次镜像。Y 按 CAD 1000/1200mm 比例及标称 2312×2010mm 外包绘制，每臂新增两张打横叠放的 1200×600mm 对桌，后续长串与组变换后继续扩展均保持完整双桌。主续按共享桌腿连通分量计算：直线/L 默认左端/上端、仅头尾可改标，Y 默认 Y 桌；逐张向上形成三列矩阵时，上排和下排各为 1 主 + 2 续。连续目录贴边放置自动成组，矩阵手柄由真实候选碰撞决定。整组拖动、共同中心旋转/镜像、复制/删除、单件编辑、一次原子撤销及识别门禁已接通；普通选中恢复蓝色。最新前端构建、扩展纯函数和真实鼠标专项通过，相关几何/3D/选品回归及 Java 全量 945 项此前通过（123 项环境跳过），1024/768px 弹层可用并留存截图。旧 UI 脚本失败详见任务记录，未记为通过。真实账号与人工业务验收待执行，本任务未提交、未推送、未部署。

2026-12-17 [03 空间编辑 21 项实现核查](tasks/SPACE-EDIT-20261216-backlog.md#2026-12-17-实现核查) 对照远端 `main@6d0c440d` 与本地工作区逐项核查，已实现 1 项、部分实现 14 项、未实现 6 项。两份前端快照构建通过，定向模拟浏览器确认强排、跨底图框选与复制等能力及拆分、独立产品画布的占位状态。Java 113 项通过，含 2 项隔离 PostgreSQL 用例。旧 UI 脚本停点及桌组 Cmd 点选复测结果见任务记录，待真实图纸及正式环境验收。

2026-12-16 [03 空间编辑任务认领清单](tasks/SPACE-EDIT-20261216-backlog.md) 已根据飞书画板便签、截图和评论整理 21 项认领任务。关联已有实现及验证记录，开发、专项复测与业务验收待认领后执行。

2026-12-16 [RENDER-021 单图软装预览](tasks/RENDER-021-decor-render.md) 核实「手动空间 9」的主管桌款式被模型混用，快照及商品绑定正确。装修出图补发同机位家具编号图，按画面编号绑定商品，固定机位审图先核位置和朝向再核结构。前端构建、两项模拟 UI 和 46 项 Java 定向测试通过。本机后端已更新。真实成图人工核对通过，F7 为双侧柜主管桌，F1–F3 和 F4–F6 分别对应所选浅色和深色职员桌。

2026-12-16 [RENDER-020 按已选规格准备效果图](tasks/RENDER-020-selected-product-input-cache.md) 生图按快照绑定核验规格，缓存核验和参考图，区分目录异常、规格失效和同款覆盖。本机 Java 已更新。真实公共职员台三件合成复测中只读取一次规格，全量目录请求为零，参考图准备由冷读 1.71 秒降至缓存命中 0.10 秒；未提交计费生图。Java 全量通过，124 项按环境跳过。

2026-12-16 [PR #108 空间删除与共享选品](tasks/GEOM-010-delete-spaces.md#2026-12-16-pr-108-原子删除与共享选品修复) 合入批量选择与删除。单删、批删、撤销和重做在同一事务提交画布与选品，失败保留画布、清单、勾选和历史。共享行按实际保留房间转移或拆分并更新家具引用，撤销恢复有效复核凭据。前端构建、选品纯函数、批量删除、模块删除、房间编辑模拟回归及 Java 通过。独立 PostgreSQL 专项验证回滚、版本冲突和操作后的方案确认，人工业务验收待执行。

2026-12-16 [BUG-003 空间删除选品同步与只读入口修复](bug-records/BUG-003-space-delete-cart-sync.md) 空间删除不再按 `zoneId` 误删共享选品行，改用家具引用扣减并通过现有队列同步服务端 PUT/DELETE；撤销/重做和刷新不读回旧选品均有模拟服务端断言。只有 READ 权限的项目成员禁用批量入口。已合并 `upstream/main`（`f2011fef`），保留单房间、柱形剔除、重叠提示，并将批量操作接入共用 `ReviewRoomList`；10 项选品纯函数、前端构建、独立批量删除、模块删除、房间编辑和柱形门洞模拟回归通过。旧 `e2e:space-review` 保留 main 版本，仍含已移除入口，未记为通过。真实后端/数据库与人工业务验收未执行；功能提交已推送 `hxy/batch-delete`，PR 验收待完成。

2026-12-15 [GEOM-010 空间批量选择与批量删除](tasks/GEOM-010-delete-spaces.md#2026-12-15-批量选择与批量删除) 空间核对右栏支持减号批量模式、逐项/全选、完成计数和完整内部滚动，不包含批量重命名。实测反馈后使用淡紫标题栏，标题与完成计数同行并加大加粗，缩小减号/删除按钮，去掉用途色块、零选择提示和列表单项 ×（保留键盘 Delete）；「可用」包含系统已核验，「待复核」覆盖需修正、待校准、复核失效等全部未完成状态。整批删除只生成一次撤销快照和画布修订，同步清理关联对象与选品，单删复用同一实现；无后端接口或数据库变更。多轮 TDD 旧构建先失败后转绿，前端构建和空间核对模拟专项通过，1024/768px 真实组件预览无横向溢出。真实后端/数据库联调与人工业务验收未执行，未提交、未推送。

2026-12-16 [WORKSPACE-009 组长评审修复](tasks/WORKSPACE-009-space-structure-tree.md) 修复 5 项评审问题：空间改名传播读取完整最新画布并递增版本、保留图纸引用/模式/token 与设计空间；空间结构新增版本号与显式删除列表，锁内校验过期表单返回 409 提示刷新，楼层增删改同步递增版本且遗漏节点不再被误删；需求行内编辑按原始行局部替换并区分小数与列表编号；楼层参考图两入口共享按楼层串行队列，上传完成基于最新列表只合入新增项；清空楼层数据时解除结构空间画布绑定并恢复 `UNDECIDED` 以重新选择录入方式。Java 全量 995 项通过（0 失败、0 错误、125 跳过）；前端生产构建、需求/空间结构纯函数及需求录入、空间结构、楼层参考图（含跨入口并发场景）、项目楼层模拟回归通过；真实后端联调与本轮 PostgreSQL 迁移实测未执行。

2026-12-16 [WORKSPACE-009 空间树颜色与未编辑反馈](tasks/WORKSPACE-009-space-structure-tree.md) 左侧空间树未编辑空间文字改为更淡灰色，点击未编辑空间后该行高亮并进入原有手画模式；空间树的颜色与手画/重描预览、画布空间填充/描边、右侧「识别空间」色块一一对应（按 `structureSpaceId` / `canvasZoneId` 共享颜色索引），无功能分区颜色的自由手画或识别空间沿用空间用途配色，轮廓错误保留红色。前端生产构建、空间结构纯函数与浏览器专项、空间核对、图纸交接与项目楼层模拟回归通过，手画后截图已核对；未跑 Java 全量与真实后端联调。

2026-12-16 [WORKSPACE-009 空间结构树弹窗精简与折叠](tasks/WORKSPACE-009-space-structure-tree.md) 项目设置弹窗移除「项目成员与权限」整块，仅保留项目与空间结构（创建项目成员选择、成员组件、store 与后端成员接口不动）；楼层与功能分区行增加折叠按钮，默认展开首层及其全部功能分区，其余楼层默认折叠，展开非首层后其分区默认折叠；收起功能分区同时隐藏空间行、分区下拉与色块；「空间/房间」统一改为「空间」。前端生产构建、空间结构纯函数与浏览器专项、项目楼层、项目权限与项目小组模拟回归通过，弹窗默认展开/折叠截图已核对；未跑 Java 全量与真实后端联调。

2026-12-15 将远程 `upstream/main`（`8de56351`，10 个提交）合入 `yxj/spatial-structure-tree`，解决 14 个冲突：保留本分支侧栏空间结构树/项目需求/参考图与新弹窗布局，同时合入主线成员权限与小组、经销区监管、数据录入员、项目动态与两级计价等功能；项目设置弹窗恢复主线成员与权限矩阵且仅在结构变化时提交空间结构，成员保存无需重写结构。侧栏为非管理员保留项目视图、为管理员补充经销区管理/监管入口、为数据录入员保留商品录入入口。Java 全量 988 项通过（0 失败、0 错误、125 跳过）；前端生产构建，楼层参考图、空间结构树、需求录入、项目楼层、项目权限、项目小组、账号中心、数据录入、经销区监管、工作区隔离、侧栏收起、主工作流、计价系数、管理巡查、小组管理、报价与冒烟等模拟回归通过；`e2e:module-recommendations` 停在既有家具复制 +200mm 偏移断言（当前实现为避免重叠改用右下空位偏移，与本次合并改动无关）；真实后端联调与人工验收未执行。

2026-12-15 [LAYOUT-056 旋转家具按画布方向镜像](tasks/LAYOUT-056-canvas-mirror-axis.md) 修复家具旋转 90° 后水平/垂直镜像互换，并按 PR 评审补齐场景视图旋转后的屏幕轴换算；工具条与尺寸弹窗在 90°/270° 视图交换画布镜像轴，180° 保持原轴。底层几何、自动排版和 Java 语义不变，无数据迁移。前端构建、相关纯函数及模拟 API 浏览器专项通过。[PR #105](https://github.com/Chen-Minghuan/rsdp-office/pull/105) 等待复验。

2026-12-15 [WORKSPACE-011 空间设计侧栏楼层参考图](tasks/WORKSPACE-011-floor-reference-sidebar.md) 空间设计左侧栏新增「参考图」区块（空间结构树 → 参考图 → 项目需求，三块高度均分、移除拖拽分隔条）：固定大预览区默认显示第一张并提示「本区域不可动」，点击缩略图切换大图，缩略图区悬停滚轮滚动；标题栏提供上传与铅笔删除（无放大镜），上传复用项目工作台规则向当前楼层补传，铅笔进入删除状态后点击缩略图删除按钮保存、再点退出；无编辑权限的只读成员仅可查看。项目工作台继续以文件名列表显示并可删除参考图，与侧栏共用保存逻辑与楼层数据；移除画布顶部工具栏参考图入口与弹层。前端生产构建、楼层参考图（含侧栏场景）、项目楼层、空间结构树、需求录入与侧栏收起模拟回归及 `git diff --check` 通过；真实后端联调与人工验收未执行。

2026-12-15 [WORKSPACE-010 项目需求录入弹窗与搜索高亮定位](tasks/WORKSPACE-010-project-requirements-entry.md) 项目需求上传按钮改为打开「项目需求录入」弹窗：暂存原附件删除与新文件上传、AI 解析走不落库预览接口、可手工修改结论并统一保存到客户需求备注；取消不留文件。搜索改为保留全部需求条目、高亮命中并自动定位第一条、上下按钮首尾循环，无匹配时提示但保留列表。需求要点移除勾选框，点击文字直接编辑，回车或失焦自动保存到客户需求备注，Esc 取消；左侧直接按行显示已保存需求文本，修改备注、保存录入结果和刷新都不再自动调用百炼生成要点，只有弹窗「AI 解析」调用模型。Java 全量 892 项通过（0 失败、0 错误、81 跳过），前端生产构建、搜索纯函数、需求录入专项及项目楼层/权限/隔离/侧栏/主工作流模拟回归通过，弹窗/行内编辑/搜索截图已核对。真实模型解析与真实后端联调未执行。

2026-12-15 [WORKSPACE-009 空间结构树编辑与文档 AI 解析](tasks/WORKSPACE-009-space-structure-tree.md) 左侧「空间结构树」铅笔打开「编辑项目与楼层」弹窗，支持文档 AI 解析楼层/功能分区/空间并预览合并保存；楼层新增 `space_mode`：文档保存后进入手画模式并禁止上传图纸，识别成功后进入图纸识别模式，项目可继续新建楼层独立选择。文档手画空间通过 `structureSpaceId` 绑定画布几何，未画名称灰、画完名称黑且保留功能分区色块；删除几何后解绑恢复灰色，不再按同名猜测绑定。识别空间沿用用途色板。左侧树支持独立折叠展开、名称最右侧分类色块、默认首层展开；手画入口只允许从工作树选择空间，上传图纸由前后端共同拦截。Java 全量 885 项通过（0 失败、0 错误、81 跳过），前端生产构建、纯函数、空间结构/画区/项目楼层/权限/隔离/侧栏/主工作流模拟回归通过；本地 PostgreSQL 事务内验证结构表与楼层模式迁移成功，手画状态截图已核对。真实 AI 模型、真实后端联调与人工业务验收未执行。
2026-12-16 [PR #103 总览图纸识别预览与只读入口](tasks/PROJECT-007-project-overview-drawing-cards.md#2026-12-16-pr-103-评审修复) 总览读取楼层当前图纸的识别状态和预览，识别后无需先应用画布即可放大查看。只读巡查使用「查看图纸」。前端构建、Java 和七项模拟 UI 专项通过；五项旧脚本在主线基线上复现控件断言失败，详见任务记录。真实业务验收未执行。

2026-12-16 [PR #84 一次性测距与斜转家具净距](bug-records/BUG-084-measurement-review.md#2026-12-16-合并与斜转家具净距复验) 合并至统一工具栏。家具测距使用旋转后的实际占地轮廓，45° 家具相隔约 27.8 mm 时显示 28 mm，旋转视图后读数一致。构建、测距纯函数及模拟专项通过。


2026-12-16 [PR #102 门洞贴墙与柱形剔除修复](bug-records/BUG-002-space-review-design-save-gate.md#2026-12-16-合并与评审修复) 合并时保留单房间进入规则、统一工具栏和价格权限。柱形剔除只取消实际修改房间的排版确认，斜墙外开门可保存，墙角换向失败保留原标注并提示。Java、前端构建、几何纯函数与模拟专项通过。两套旧版 UI 脚本停在已移除的排版入口。

2026-12-16 [FLOW-009 空间编辑入房与方案回归](tasks/FLOW-009-room-editing-regressions.md) 合入 PR #106，在房间右侧栏恢复方案切换、新建 Plan B 和清空选品。项目清单允许确认边界重叠的空间。原图摆位只核验当前房间，切换到待复核的房间时显示原因。前端构建、四项模拟 API 专项和 Java 全量重跑通过。三个既有 UI 脚本停在旧控件断言，详见任务记录。

2026-12-15 将远程 `origin/main`（`6e31ddeb`）合入 `zwx/feat-project-bench-image`，解决进度文档冲突并保留双方记录；接纳家具旋转及场景视图旋转后的镜像轴修正，当前分支的项目总览与图纸识别实现保持不变。前端生产构建及 `e2e:multi-furniture` 模拟 UI 通过；真实后端/账号、独立 lint/typecheck、统一 CI 和人工业务验收未执行，本次未推送、未部署。

2026-12-15 [PROJECT-007 双轴审查修复与回归](tasks/PROJECT-007-project-overview-drawing-cards.md) / [PROJECT-006 项目参考图](tasks/PROJECT-006-fixed-project-reference-cover.md)：修正空 `confirmedSlot` 误标已确认、重新识别及画布恢复覆盖已有设计、PDF 默认页绕过、持续查询失败后的续查、切层状态残留、只读恢复清空、拖放未执行、未校准/无效轮廓面积与描摹上传错误；项目参考图补齐账号核验头、404/读取故障区分、换格式清理失败回滚和按项目串行化并发替换。新增 3 项 MockMvc 测试及封面并发测试，Java 全量 937 项，0 失败、0 错误、125 项 PostgreSQL 环境门控跳过；前端生产构建及总览上传、主工作流、冒烟、渐进识别、图纸交接、垫图描摹、空间核对及竞态、项目楼层、管理员巡查、账号隔离、楼层参考图、图片/PDF 共 13 项模拟 UI 通过。脚本静态检查与 `git diff --check` 通过；真实后端/账号/AI/PostgreSQL、CAD、独立 lint/typecheck、统一 CI 和人工业务验收未执行，本轮未提交、未推送、未部署。

2026-12-15 [PROJECT-007 项目总览图纸卡片](tasks/PROJECT-007-project-overview-drawing-cards.md) 项目总览内容区新增页面级图纸拖放上传：文件拖入任意位置显示释放提示，移出或切换项目/楼层时清理状态；复用原有单文件校验、PDF 选页、自动识别和已有设计防覆盖流程。按钮原拖放区域与页面监听不会重复创建识别任务，只读或忙碌时不上传并阻止浏览器直接打开文件。前端生产构建、总览上传专项与主工作流模拟 UI 通过；真实后端、真实账号/图纸和人工业务验收未执行。

2026-12-15 将远程 `origin/main`（`8de56351`）合入 `zwx/feat-project-bench-image`，解决进度文档与图纸识别组件两处冲突：保留当前分支的总览/图纸页共用上传识别 composable，并将主线识别完成后刷新项目动态迁入该 composable；双方进度记录均保留。前端生产构建通过；总览上传筛选与渐进识别模拟 UI 通过；Java 全量 930 项，0 失败、0 错误、125 项数据库环境跳过。主工作流模拟 UI 两次均停在既有项目参考图图片解码断言（`EncodingError`），未作为通过项；真实后端、真实账号/图纸、CAD 与人工业务验收未执行。

2026-12-15 [PROJECT-007 项目总览图纸卡片](tasks/PROJECT-007-project-overview-drawing-cards.md) 房间进度表的房间名称、空间分类和客户确认状态表头新增漏斗筛选：名称按输入片段即时匹配，分类与状态选项取自当前楼层完整列表并去重，支持叠加筛选、恢复全部、无结果清除、外部点击/Esc 关闭和切层清空。前端构建、总览上传筛选及主工作流模拟 UI 通过；真实账号、真实后端与人工业务验收未执行。

2026-12-15 [PROJECT-007 项目总览图纸卡片](tasks/PROJECT-007-project-overview-drawing-cards.md) 项目总览楼层图纸上传按钮下方移除 `DesignSpaceSwitcher`，改为复用从 `SpaceReview` 抽离的 `ReviewRoomList`（原 `review-room-list`）展示空间状态与属性，编辑成员可改名、删除与确认复核，点击空间列表按钮设置当前空间并跳转到 `/canvas?floorId=<当前楼层>`，在整层空间核对画布中选中对应空间且其他空间保持可见；只读成员与管理员巡查隐藏编辑入口。前端构建与总览上传模拟 UI 通过；此前空间核对、复核异步切层和管理员巡查模拟 UI 已通过；真实后端与人工验收未执行。

2026-12-15 [PROJECT-007 项目总览图纸卡片](tasks/PROJECT-007-project-overview-drawing-cards.md) 项目总览的楼层图纸上传面板改为复用图纸页的上传、识别与进度流程：保留「平面图」按钮样式，支持点击/拖放选图，上传后立即自动识别（总览不显示识别按钮，识别中上传按钮显示「正在识别」及当前阶段与百分比，识别成功或已有当前图纸时显示「当前图纸」及截断的文件名，下方紧贴无文字进度条），识别成功后自动应用结果并停留在项目总览，不显示识别或应用按钮；只读成员不可上传；总览上传面板下方不再提供手动画图入口。前端构建及总览直传、图纸交接、项目楼层、渐进识别、主工作流模拟 UI 通过；真实上传、AI 识别、真实账号与人工验收未执行。

2026-12-15 [PROJECT-007 项目总览图纸卡片](tasks/PROJECT-007-project-overview-drawing-cards.md) 合并 `origin/main`（`4bec9861`）并解决总览页面与 E2E 冲突：保留总览隐藏滚动条、图纸卡片和「上传楼层图纸」入口，接纳主线移除总览右侧需求栏（需求面板保留在应用左侧栏）和「图纸与绘图」标题；同步修正管理员巡查、隔离与渐进识别脚本选择器。前端构建及主工作流、管理员巡查、项目楼层、楼层参考图、账号隔离、渐进识别模拟 UI 通过；真实后端、真实账号/图纸与人工业务验收未执行。

2026-12-15 整合「空间设计」与「产品选型」为「空间编辑」：顶部导航合并为四项（项目工作台、产品库、空间编辑、项目清单）；全层态与单房间态通过左上角「进入房间 / 退出房间」切换，按 6 区统一工具栏排布（含自定义矢量图标及置灰态），并将家具镜像与旋转 90° 提至顶部工具栏、移除单房间冗余顶部信息栏。进入房间与后端保存/推荐改为按当前选中空间独立校核，允许空间重叠并增加进入前确认弹窗。拆分空间与进入产品画布按钮已就位并提示开发中。Java 928 项通过（0 失败、0 错误、122 项按环境跳过），前端生产构建通过；端到端模拟脚本与真实前后端联调未执行。


2026-12-15 [WORKSPACE-008 项目空间规划树](tasks/WORKSPACE-008-project-space-plan.md) 项目编辑支持先建楼层下的自定义功能分区和房间，再选填标准用途或关联画布空间。保存按楼层修订核对，批量修改原子提交。前端构建、楼层、权限和工作流模拟回归、Java 全量及隔离 PostgreSQL 专项通过，真实业务验收待执行。

2026-12-14 将远程主分支 `a0fdaac1` 合入 `codex/project-member-permissions`。方案清单的 CSV 预览与下载使用项目计价，项目创建侧栏沿用小组指派与负责人权限。管理员通过[经销区监管](tasks/TENANT-008-dealer-oversight.md)查看业务详情，报价保持隐藏。前端构建、工作流及冒烟、两级系数、清单报价、成员与小组、账号隔离和监管模拟回归通过。隔离 PostgreSQL 上 929 项 Java 测试通过。

2026-12-14 [PR #94 空间操作提示与工具退出](tasks/UI-001-nearby-notifications.md#2026-12-14-pr-94-合并修复) 普通操作结果显示在画布顶部，空间复核失败显示在画布中央。统一工具退出并清理离开页面或楼层后失效的提示。沿用主线的空间复核、管理员巡查和垫图描摹规则。 前端构建、五组纯函数及相关模拟浏览器回归通过；Java 852 项，0 失败、0 错误、78 项跳过。

2026-12-14 [PR #99 画布缩放与框选](tasks/LAYOUT-012-layout-dimensions.md#2026-12-14-pr-99-合并修复) 增加屏幕坐标标注层，保留低倍率关键尺寸、0 mm 刻度、选品角标和只读保护。滚轮合帧保留缩放边界行为，跨底图框选屏蔽原生拖图和文字选择。前端构建、家具占地单测和十一项模拟浏览器回归通过。真实图纸与原故障浏览器环境待复验。

2026-12-14 [PR #91 家具复制与双轴镜像](tasks/LAYOUT-054-furniture-validation-door-wall.md#2026-12-14-pr-91-合并修复) 复制落位和镜像共用通道约束，垂直镜像同步会议桌占地、椅子活动区和效果图参考。跨空间粘贴在任何识别操作前拒绝，家具快捷键保留页面文本复制。合并验证记录见任务文档。

2026-12-14 [PR #101 项目需求附件与商品库分页](tasks/WORKSPACE-007-project-requirement-attachments.md#2026-12-14-pr-101-合并修复) 附件写入绑定会话，上传或删除同步项目需求修订，管理员按项目只读权限查看附件。修复私有路径、长文档总结、商品详情返回分页和普通空间设计返回入口。Java 849 项，0 失败、0 错误、7 项跳过。已完成隔离 PostgreSQL 迁移与真实附件接口验证，总结使用本地模拟模型。

2026-12-14 [PR #93 项目清单合并修复](tasks/FLOW-007-product-scheme.md#2026-12-14-pr-93-合并修复) 客户批注按空间串行保存，CSV 绑定楼层和方案确认，房间方案、家具摘要与效果图独立重试。修复搜索索引更新和巡查写入入口。前端构建、3 项纯函数测试、13 项模拟浏览器测试通过。Java 775 项，0 失败、0 错误、78 项跳过。产品方案专项在合并前后均停在既有模板 ID 断言。真实后端联调与人工业务验收未执行。

2026-12-14 [PR #90 图纸工作台与垫图描摹](tasks/UPLOAD-003-drawing-workbench-redesign.md#2026-12-14-pr-90-合并修复) 上传识别与手动画图使用平级入口，支持预览缩放、拖动与自适应进度。描摹稿保存底图坐标与校准比例，楼层切换及重进时保护现有草稿。停止查看进度后可继续查询原后台任务。合并验证记录见任务文档。

2026-12-14 [PR #92 单模块参数精简与旧方案兼容](tasks/LAYOUT-036-solve-modes.md#2026-12-14-pr-92-单模块参数精简与旧方案兼容) 自动布局参数支持 50 mm 步进及最低 10 mm 的实际尺寸。间距保留折叠编辑，重开旧方案沿用间距、评分和固定件数。前端构建、3 项排版单测及 7 项模拟浏览器回归通过。产品方案专项在合并前后均停在既有模板 ID 轮换断言。真实后端联调未执行。

2026-12-14 [PR #75 商品库浏览缓存与会话复核](tasks/CAT-023-local-product-shelf.md#2026-12-14-pr-75-合并复核) 商品库和本地商品列表保留查询上下文并后台刷新。跨标签页会话核对期间暂停写入，本地列表收到 401 即清除旧商品。失效选品目标恢复普通浏览，推荐模式可以直接加载高级筛选。前端构建、Java 全量及相关模拟回归通过，产品方案专项与主分支基线在同一断言失败。

2026-12-14 [PR #87 空间着色与自动复核](tasks/FLOW-004-review-gate-and-batch-confirm.md#2026-12-14-pr-87-空间着色与自动复核) 空间核对共用用途色板，区分待校准与几何错误。系统核验和人工确认分别记录，切楼层及继续编辑后不串写或回填过期复核凭据，保留显式人工升级入口。前端构建、3 项纯函数测试及 8 项模拟浏览器回归通过。Java 全量 760 项，0 失败、0 错误、78 项按环境跳过。真实后端联调与业务验收未执行。

2026-12-14 [PR #83 画布弹层与尺寸弹窗](tasks/GEOM-019-undo-redo-shortcuts.md#2026-12-14-pr-83-合并复核) 建筑标注、泡泡图和设施弹层点击画布后收起。组合尺寸弹窗操作列可完整显示。批量尺寸未提交的宽深在撤销和重做后保留，巡查只读、方案忙碌和拖动期间停用弹窗快捷键。前端构建和七项模拟浏览器回归通过。

2026-12-14 [PROJECT-007 项目总览图纸卡片](tasks/PROJECT-007-project-overview-drawing-cards.md) 总览图纸仅展示当前楼层首张图纸，上传入口统一为参考图样式、灰色边框且按下变紫的「楼层图纸上传」面板，点击进入图纸上传/识别页；楼层参考图与表格右侧新增跨区高度空间。图纸与楼层参考图支持视口放大，空楼层显示不可点击占位图和「尚未上传图纸」，关闭预览后焦点回到卡片。合并 origin/main 时修复表格孤立文本，并把管理员需求只读断言改到右侧需求面板。前端构建、主工作流、项目楼层、渐进识别及此前管理员巡查、楼层参考图与模拟冒烟通过；`e2e:workspace-isolation` 在既有失效的管理员登录文案断言处失败。Java 全量 760 项，0 失败，78 项数据库门控跳过。真实后端与人工验收未执行。

2026-12-14 [PR #97 手动家具目录与款式推荐](tasks/RECOMMEND-002-module-size-matching.md#2026-12-14-pr-97-款式推荐与手动家具目录) 手动排版隐藏 9 个带椅桌型预设，保留单桌和独立座椅。款式推荐继续显示非空区域备注、缺尺寸数量和偏好排序结果。前端构建、家具占地纯函数及 7 项模拟浏览器回归通过。真实商品联调未执行。

2026-12-14 [PR #74 系统管理员项目巡查](tasks/TENANT-006-admin-project-audit.md#2026-12-14-合并复核) 收紧历史项目与效果图任务的只读权限，补齐图纸恢复、3D 白模和通道只读、工作区核价及大图读取。前端构建、巡查及相关模拟浏览器回归、Java 全量与隔离 PostgreSQL 权限专项通过。真实账号与生产环境验收待执行。

2026-12-14 [PR #95 自动布局入口与确认门禁](tasks/LAYOUT-042-apply-edited-preview.md#2026-12-14-pr-95-自动布局入口合并修复) 自动布局按待应用预览切换应用和确认推荐入口。进入推荐实时复核当前排版，有效确认可复用。3D 白模拖动成功后使本空间排版确认失效。前端构建、3 项纯函数与 9 项模拟浏览器回归通过。旧原图排版专项在基线和合并版本均于测试空间入口超时，现行原图交互已通过预览拖动专项。真实联调和人工验收未执行。

2026-12-14 [PR #86 一键复核版本一致性](tasks/FLOW-004-review-gate-and-batch-confirm.md#2026-12-10-pr-82-一键复核版本一致性修复) 保存与一键复核使用同一送审修订，响应期间的编辑和临时预览不会混入汇总，旧确认凭据不会回填到新画布。项目设置拒绝重复提交，项目封面继续沿用 [PROJECT-006 固定图](tasks/PROJECT-006-fixed-project-reference-cover.md)。前端构建、复核消息单测及模拟浏览器回归记录见任务文档。

2026-12-13 [CAT-026 返回空间总览移至空间标题栏](tasks/CAT-026-return-overview-scheme-header.md) 产品选型的“返回空间总览”从右侧设计工作侧栏移到空间标题栏最左侧、楼层标识 `1F` 之前，点击行为不变；侧栏只保留空间名和收起按钮。新增位置回归先在旧构建失败、修复后通过；前端生产构建、`e2e:workflows` 与 `e2e:templates` 通过。真实页面人工观感和业务验收未执行；已提交 PR #101。

2026-12-13 [CAT-025 商品库动态每页条数与标题精简](tasks/CAT-025-catalog-dynamic-layout.md) 商品库默认按实际可用宽高和卡片列数计算每页条数并显示在原有选择器中，保留 10/20/50/100 手选；移除左上角大标题，统计和搜索上移，右侧操作并入统计行；自选组合提示精简为“拖入组合卡或点 ＋ 添加，保存后可在方案页应用。”右侧组合卡与收藏夹不变。自动条数纯函数测试、前端生产构建、商品筛选分页专项和主工作流模拟 UI 通过；本机真实 3001 页面在笔记本缩放后视口核对为 20 条（5 列 × 4 行），计算会纳入右侧组合/收藏栏高度，滚动到底后商品区与右栏底部对齐，分页栏后无大块空白。真实业务数据和不同客户屏幕人工业务验收未完成；已提交 PR #101。

2026-12-12 [WORKSPACE-007 项目需求多附件与多来源总结](tasks/WORKSPACE-007-project-requirement-attachments.md) 已完成文字型 PDF/DOC/DOCX 多附件上传、私有存储、手工补充与多来源 AI 总结，总结态隐藏文件卡片。Java 全量 809 项、0 失败（78 项环境跳过）；前端生产构建、`e2e:project-floors`、`e2e:workflows` 与 `MOCK_API=1 e2e:smoke` 通过；隔离真实 PostgreSQL 上验证迁移、三格式解析（PDF 63 字 / DOCX 34 字 / DOC READY）、真实 `qwen3-vl-plus` 生成编号要点、同版本 `cacheHit=true`、删除附件版本 5→6 后重新生成，页面截图已核对。第一版不包含 OCR、扫描件、异步任务或公开下载；已提交 PR #101。

2026-12-12 [GEOM-003 移除工装示例](tasks/GEOM-003-space-review-workbench.md#2026-12-12-移除工装示例) 空间核对和图纸识别移除内置示例入口、示例空间与底图，清理空间核对侧栏提示。空楼层可上传图纸识别或手动画区。前端构建通过。空间核对、建筑标注、布置区、图纸交接、工作流、冒烟及旧草稿恢复均通过模拟浏览器验证。

2026-12-11 [TENANT-003 账号浮层精简](tasks/TENANT-003-workspace-account-center.md#2026-12-11-账号浮层精简) 去掉「工作区中心」标题及收藏/工作区账号数字徽标，退出登录移入浮层底部并以分隔线隔开，账号行只保留头像和姓名（去掉角色标签与展开箭头）；展开仅按需读取最近报价，不再请求成员列表和收藏数。已合并 upstream/main（33 个提交，冲突保留双方内容），合并后构建、账号中心、收藏页、工作流、项目楼层和工作区隔离模拟 UI 通过；项目权限脚本被总览隐藏操作入口的既有问题阻塞，上游同版本脚本同样失败。

2026-12-11 [PR #75 同账号草稿保护与列表401即时失效](tasks/CAT-023-local-product-shelf.md#2026-12-11-pr-75-同账号草稿保护与列表401即时失效) 跨标签页通知先核对身份，同账号且权限上下文不变时保留未保存表单，换账号、退出或无法确认时仍刷新隔离；商品列表 HTTP/业务 401 在身份复核前立即删除缓存、隐藏旧商品并显示提示，迟到请求继续由请求序号、会话代次和查询指纹拦截。普通与 `/office`、BroadcastChannel 与 storage 降级回归均通过，真实后端和真实 bfcache 未验收。

2026-12-10 [PR #75 会话恢复、收藏隔离与筛选竞态收尾](tasks/CAT-023-local-product-shelf.md#2026-12-10-pr-75-会话恢复收藏隔离与筛选竞态收尾) 收藏 ID、侧栏及在途请求随账号切换立即失效；高级筛选等待真实列表请求，连续操作和选品搜索避免提前结束或重复请求；仅明确 401 清除会话，BroadcastChannel 不可用时使用 storage 降级，persisted `pageshow` 重新鉴权。普通与 `/office`、正常通道与 storage 降级回归均通过；pageshow 使用合成事件，真实 bfcache 和真实后端联调未验收。

2026-12-10 [PR #75 身份复核失败缓存清理](tasks/CAT-023-local-product-shelf.md#2026-12-10-pr-75-身份复核失败缓存清理) 商品列表恢复后回源 401、`/api/auth/me` 又返回 503 时，当前查询立即删除缓存、清空旧商品和统计并显示错误提示；旧账号或旧查询的迟到响应仍直接丢弃。会话脚本补齐首页快照与商品详情 mock，普通和 `/office` 会话回归、筛选及工作流回归通过，真实后端联调未执行。

2026-12-10 [PR #75 main 合并与推荐模式兼容](tasks/CAT-023-local-product-shelf.md#2026-12-10-pr-75-main-合并与推荐模式兼容) 合并最新 main，解决进度、选品 URL、商品页和选品回归四处冲突。保留两库桌型搜索与规格推荐，缓存按推荐/浏览模式隔离，账号切换同时作废旧推荐；前端构建及选品、楼层竞态、筛选、会话、工作流模拟回归通过，真实后端联调未执行。

2026-12-11 [BUG-002 空间复核迟到响应与暂停提示](bug-records/BUG-002-review-response-lifecycle.md) 记录早期分支遇到的旧复核回执和暂停提示残留。合并版本沿用主线复核队列和版本核验，补齐页面消息的清理。

2026-12-11 [FIX-001 老库缺列排查](tasks/FIX-001-floor-plan-analysis-missing-columns.md) 撤回为 `floor_plan_analysis` 增加旧布局列的脚本与启动登记。保留既有退役迁移和启动报错排查历史，具体旧引用尚未定位。

2026-12-10 [FIX-002 Nuxt 开发环境缓存排查](tasks/FIX-002-nuxt-dev-server-base-url-cache.md) 记录单机开发服务因缓存中的 `baseURL` 出现 Invalid URL 的原因及独立端口验证。此次排查只修改本地缓存。

2026-12-12 [BUG-002 复核门禁、门洞贴墙与多房间剔除](bug-records/BUG-002-space-review-design-save-gate.md) 保存门禁改用库内原始 mode，建筑标注不再使空间复核失效；门洞支持斜墙、内外开及凹墙/窗联合限宽，跨墙或连续移动保持原内外开；总览以一个「剔除区域」入口统一「画柱子剔除 / 空间相减」，柱形改为逐点点击连线、点击起点或 Enter 完成，并与沿墙重描共用下一点辅助线及屏幕 8px 水平/垂直吸轴，坐标不按 100mm 取整，支持逐点/逐个草稿撤销恢复；一批柱形可原子作用于多个房间，有交集才切、无交集忽略，整批无交集不写历史，任一有效相交项形成孔洞或分裂则整批拒绝，整批一次撤销/恢复。Java 定向 24 项、前端构建、障碍/排版工具测试、建筑标注与空间核对模拟画布回归通过；真实业务联调与人工验收未执行，未提交、未部署。

2026-12-12 [GEOM-016 泡泡图审查补全](tasks/GEOM-016-layout-boundary.md#2026-12-12-审查复验与数值容差补充) 白模与二维同步过滤隐藏泡泡图；矩形识别容差已记录单位、用途和阈值，新增边界测试。前端构建、24 组布置区纯函数、白模纯函数、布置区/白模模拟 UI 通过；白模过期保存回执、重叠空间夹具及路由等待已修正。真实数据库与人工业务验收、独立 lint/typecheck、CAD 和统一 CI 未执行，本轮补充尚未提交或部署。

2026-12-12 [WORKSPACE-005 项目总览需求侧栏](tasks/WORKSPACE-005-project-overview-navigation.md) `?view=overview&floorId=…` 总览新增右侧栏，顶部复用项目需求面板，桌面宽度为 240px（2xl 为 270px）；桌面端贯穿工作台内容区全高并与总览主体分别滚动，窄屏排列在主体下方，项目列表和图纸识别视图不变。审查补全移除未持久化的地址/联系方式输入，并阻断总览项目树按钮及双击编辑。前端构建、主工作流与项目楼层模拟 UI 通过；真实登录页面、人工业务验收、独立 lint/typecheck 与统一 CI 未执行，功能提交至 `8464eef6`，本轮审查修复尚未提交、未部署。

2026-12-11 [GEOM-016 泡泡图家具新增与取消边界拦截](tasks/GEOM-016-layout-boundary.md#2026-12-11-泡泡图新增家具与取消家具边界拦截) 泡泡图仅作可视化，家具可跨出或完全离开泡泡图，真实房间、障碍、通道、碰撞和组合净距仍由前后端硬校验。初审补齐快捷栏添加家具、隐藏后恢复入口，并统一项目总览隐藏项目树操作与导入记录的判定；新增回归先在旧实现失败，修复后通过。初审前端构建、5 组相关纯函数、11 项相关模拟 UI 和 Java 全量 728 项通过（0 失败、0 错误、77 项数据库环境门控跳过）。续修增加购物车历史恢复的有效行 ID 守卫，修正排版购物车夹具及现行空间路由/窄屏滚动断言，并按 LAYOUT-052 改写预览吸附回归；最新构建及排版规划、模块删除、预览拖动、泡泡图、多家具、主工作流和模拟冒烟均通过。真实数据库与人工业务验收、独立 lint/typecheck、CAD 和统一 CI 未执行，未提交或部署。

(tasks/GEOM-016-layout-boundary.md#2026-12-11-布置区快捷工具栏与椭圆颜色) 选中矩形/椭圆后，贴区域下方的浮动工具栏支持添加家具、形状切换、预设色板和叉号删除；椭圆保存 64 点实际轮廓与四点控制框，支持四角缩放、精确切回及同步旋转/校准，二维显示与白模共用轮廓，不参与家具排版边界或服务端家具校验。颜色只改二维显示且不失效排版，形状变化正常失效；普通多边形和无 `shape` 旧区域不显示工具栏。23 组纯函数、前端构建、布置区/设施专项及主工作流模拟 UI 通过；真实后端/数据库、人工业务验收、独立 lint/typecheck、Java/CAD 未执行，未提交或部署。

2026-12-11 [GEOM-016 矩形布置区角点缩放](tasks/GEOM-016-layout-boundary.md#2026-12-11-矩形布置区角点缩放) 新绘制的矩形/多边形布置区分别持久化 `shape=rect/polygon`；矩形拖角固定对角、沿局部邻边非等比缩放并保持直角，支持空间旋转后的矩形，退化或翻转时保留最后有效预览。普通多边形及无 `shape` 旧区域仍只编辑单顶点，不做启发式迁移。前端构建、18 组纯函数断言、布置区/设施专项及主工作流模拟 UI 通过；真实后端/数据库、人工业务验收、独立 lint/typecheck、Java/CAD 未执行，未提交或部署。

2026-12-12 [LAYOUT-054 家具编辑校验修复](tasks/LAYOUT-054-furniture-validation-door-wall.md) 修复镜像写入校验、Java `mirrorY` 实际确认、识别中 Ctrl+V 门禁、紧凑复制、副本净空提示和白模配椅朝向；新增门洞贴墙、保存拦截和旧数据提示已按用户要求撤回，原有自由门洞能力保留。撤回后前端构建、6 组几何/布局测试、家具/识别粘贴/建筑标注 3 个浏览器专项及 Java 65 项定向测试通过；`e2e:furniture-modules` 停在既有初始化 `state=null`，真实登录页未绕过。当前修复已追加到 [PR #91](https://github.com/Chen-Minghuan/rsdp-office/pull/91)，已合并最新 `main`、解决 4 处冲突并重新回归，等待用户实测。

2026-12-10 [LAYOUT-052 家具复制多方向落位](tasks/LAYOUT-052-duplicate-furniture-fallback-placement.md) / [LAYOUT-053 批量复制粘贴与垂直镜像](tasks/LAYOUT-053-furniture-batch-copy-paste-mirror.md) 家具复制修复固定右下偏移及重叠校验盲区，支持单件/批量复制、Ctrl/Cmd+C/V、双轴批量镜像和 session-only 剪贴板；镜像贯通实际占地、座椅净空、2D/3D 与效果图后端。前端构建、家具/删除/通道模拟 UI、五项前端定向测试及 Java 31 项定向测试通过；主流程和白模浏览器脚本仍有已记录失败。052/053 已创建 [PR #91](https://github.com/Chen-Minghuan/rsdp-office/pull/91)，后续六项修复见 LAYOUT-054。

2026-12-12 [LAYOUT-055 参考原图评审修复](tasks/LAYOUT-055-direct-reference-recognition.md) 非空画布在裁图成功并复核修订后才清空；比例无效的识别项由后端降为 low。布置区显隐、改名和设主保留参考草稿。尺寸弹窗绑定打开时的家具并保留待提交尺寸，草稿越界按正式占地校验，S04 白模沿用二维的基准朝向。验证结果见任务记录。

2026-12-12 [PR #98 家具选品角标评审修复](bug-records/BUG-001-furniture-selection-fill-opacity.md#pr-98-评审修复) 将组合角标的勾置于组号上方，缩小左右留白。50% 缩放时验证密集排列的相邻组号可完整读取。补齐专项脚本的 `jiti` 直接开发依赖，锁文件安装、前端构建和角标模拟 UI 回归通过。

2026-12-12 家具选品角标按实测反馈恢复原紫色 `bg-accent`，家具主体填充改为不透明 `accent-tint` 浅紫；色块尺寸保持上一版固定 18px，未采用分级缩放方案。前端构建与全量浏览器回归通过，覆盖 82 个注册模板、无模板家具及 50%/100%/200% 缩放；紫色桌面 MOCK 观感已复核。组号、逐件选品、选中蓝描边和占地重叠逻辑不变，未提交、未部署。

2026-12-11 家具选品展示定稿为「中心状态角标 + 极淡绿底」，废弃星标及屏幕外接框定位。单件已选显示绿色勾；同模块至少两件时沿用原 `catalogSelectionSlots` 组号，已选为 `✓ 1-1`、未选为 `1-2`，组内逐件判断并随增删自动切换；角标固定在家具中心，旋转、镜像和缩放不跳动，当前选中蓝描边与占地重叠样式不变。「② 选品」右侧显示 `✓ 已选品`。[BUG-001](bug-records/BUG-001-furniture-selection-fill-opacity.md) 修复 `fill-opacity: 0.18` 导致底图穿透的问题，家具填充统一为不透明 `#e8f6ed`。前端构建、`e2e:furniture-selection-badges`（82 个注册模板及无模板家具）、`e2e:catalog-selection`、`e2e:module-recommendations` 和桌面浏览器 MOCK 复核通过；选品脚本候选提示补充加载完成等待。真实业务联调与人工验收未执行，未提交、未部署。

2026-12-11 [LAYOUT-055 分支评审补测与测试入口修复](tasks/LAYOUT-055-direct-reference-recognition.md) 规范/需求双轴评审未发现生产代码硬性契约问题；补齐三份任务元数据，修正排版规划购物车 CartDto、页签恢复和窄屏可达断言、单空间推荐前画布保存 mock，以及自动布局权限与模块选择器。前端构建、五项布局/参考纯函数、`e2e:preview-drag`、`e2e:multi-furniture`、`e2e:single-space`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、完整 `e2e:layout-planning` 与 `e2e:auto-layout` 通过；Java 全量 743 项，0 失败、0 错误、77 跳过。UI 均为本机 Chrome + 模拟 API；真实后端/Qwen、业务验收、独立 lint/typecheck、统一 CI 和 CAD 测试未执行，CAD 代码未改动。

2026-12-11 [LAYOUT-043 组合面板移除综合评分排序](tasks/LAYOUT-043-reference-and-mixed-layout.md) 删除「综合评分排序」开关，组合求解不再传 `scoreMode`，自动组合和参考原图应用偏好均显式剔除该字段，固定使用默认 legacy 排序；共享 balanced 算法和单模块入口不变。前端构建、`test:mixed-layout`、`e2e:preview-drag` 通过，专项实际断言开关不存在、应用后偏好无 `scoreMode`，并继续覆盖组合生成/拖动/应用及参考识别。浏览器使用本机 Chrome 和模拟 API；真实联调、业务验收、独立 lint/typecheck 与统一 CI 未执行。

2026-12-11 [LAYOUT-043 组合面板移除三项间距输入](tasks/LAYOUT-043-reference-and-mixed-layout.md) 删除「离墙距离、组合净距、距保留家具」三个可调输入及可变状态，新组合固定使用 `OFFICE_LAYOUT_SPACING`（0/900/0 mm）；算法、默认约束、历史布局间距及参考原图全零间距不变。前端构建、`test:mixed-layout`、`e2e:preview-drag` 通过，专项实际断言三个输入不存在并覆盖后续组合与参考流程；`e2e:layout-planning` 仍停在既有第 198 行撤销选品断言，未进入本次组合段。浏览器使用本机 Chrome 和模拟 API；真实联调、业务验收、独立 lint/typecheck 与统一 CI 未执行。

2026-12-11 [LAYOUT-055 参考识别固定图例宽深提示词](tasks/LAYOUT-055-direct-reference-recognition.md) 提示词要求模型选定一条图例记录后，按固定 widthMm/depthMm、方向和有效 crop 尺度生成同中心归一化 bbox，同一 templateId 多规格不得混用，不得按绘制大小、遮挡或截断缩放；缺少尺度时低可信且不保证固定毫米尺寸。仅改提示词和请求断言，后端响应与前端家具几何不做二次覆写。JDK 21 定向 42 项通过；Java 全量 727 项，0 失败、0 错误、67 跳过；真实 Qwen 遵守提示词与固定图纸业务验收未执行。

2026-12-11 [LAYOUT-055 参考草稿右键编辑](tasks/LAYOUT-055-direct-reference-recognition.md) 草稿家具右键打开共用尺寸弹窗，支持毫米宽深、原位换图例、水平镜像、复制、90°/任意角度旋转与删除；操作仅更新归一化草稿和 manual 证据，任意角度保留本地宽深，仍须显式应用并通过完整校验。前端构建、两项纯函数、`e2e:preview-drag`、`e2e:multi-furniture`、`e2e:single-space` 与 `e2e:workflows` 通过；浏览器均使用模拟 API 和本机 Chrome，真实后端/Qwen、业务验收、独立 lint/typecheck 与统一 CI 未执行。

2026-12-11 [LAYOUT-055 紫色按钮直调参考识别与草稿确认](tasks/LAYOUT-055-direct-reference-recognition.md) 保留删除独立面板、类型/图例选择和紫色按钮直调 recognize，恢复可编辑参考草稿：全部有效项（含 low）识别后不写正式家具，用户可选择、拖动、旋转、删除；low 逐项确认或删除，实际操作记录 manual。草稿重叠双方及超出当前空间轮廓的项实时显示红色虚线，解除重叠时双方红边同步消失。只有显式「应用当前方案」才执行完整校验并写入，重叠等失败保留草稿和任务。保留实际尺度上下文、清空确认、取消、跨页编辑快照、来源/排版签名和防旧结果覆盖。前端构建、两项纯函数、`e2e:preview-drag` 与 `e2e:workflows` 通过；专项覆盖重叠/越界红边及两个 high bbox 重叠后拖动解除再应用。`e2e:layout-planning` 仍停在既有「undo restores associated selections」断言，未改撤销/购物车逻辑。浏览器均使用模拟 API 和本机 Chrome；真实后端/Qwen、业务验收、独立 lint/typecheck 与统一 CI 未执行。

2026-12-10 [PROJECT-006 项目总览固定参考图](tasks/PROJECT-006-fixed-project-reference-cover.md) 删除项目级参考图上传、保存、DTO/实体字段及旧 PATCH，所有项目总览改用同一前端固定 PNG；保留楼层参考图、共享上传组件与历史数据库列，不识别固定图片。当前复验的前端构建、主工作流/项目楼层/楼层参考图/项目权限/模块推荐/账号隔离/项目刷新/项目阶段及模拟冒烟均通过（浏览器均拦截 API）；补测历史项目图片字段不会触发旧图请求，并按 HOME-001 修正账号隔离脚本的默认展厅流程。Java 全量 730 项、0 失败、0 错误、77 项数据库环境门控跳过。真实后端/PostgreSQL、人工业务验收、独立 lint/typecheck 与 CI 未执行；本次测试与文档补全尚未提交，未部署。
2026-12-10 [LAYOUT-054 识别评审修复](tasks/LAYOUT-054-reference-orientation-evidence.md) 中背转椅按 S04 基准朝向额外映射 180°；方向性家具的 `NONE` 不再保留 high/mid；L 型桌在左右翼镜像尚未支持前统一 low；非法 group 的回退 ID 避开当前响应内全部合法和已分配 ID。Java 定向 42 项、前端构建及完整 `e2e:preview-drag` 通过，浏览器实际覆盖 S04 外层 180°、内部 0°。默认 JDK/Playwright 环境失败及旧构建入口超时已记录并在切换 JDK 21、本机 Chrome 和重建后解决；真实 Qwen 与业务验收未执行。

2026-12-09 [LAYOUT-054 家具方向证据与确定性角度映射](tasks/LAYOUT-054-reference-orientation-evidence.md) 家具识别内部协议改为 `featureDirection/longAxis`，模型不再计算数值角度；后端固定映射 DOWN/LEFT/UP/RIGHT 为 0/90/180/270°，无方向家具按长轴换算，UNKNOWN、非法、缺失及旧式仅数值角度响应强制 low。对外 `FurnitureMark`、控制器和前端生产渲染不变；方形 L 桌仍按突出部分判断。Java 全量 726 项、0 失败、67 跳过，前端构建、混合布局纯函数及完整 `e2e:preview-drag` 通过，实际覆盖 L 桌外层 270°、内部 0° 图例和后续应用流程。测试入口同步当前选品工作区路由与款式推荐页签；真实 Qwen、用户样本及旋转版本准确率验收未执行。

2026-12-09 [LAYOUT-053 家具识别实际空间比例](tasks/LAYOUT-053-reference-scale-context.md) 识别接口新增可选 `spaceContext`（裁图毫米宽深、房间宽深/净面积）；后端从准备后的裁图读取像素宽高，按裁图毫米计算 mm/px 并注入 `{{SPATIAL_CONTEXT}}`，提示词据此估算家具占地宽深、对比图例规格并判断朝向。3% 宽高比不一致、房间面积量级不可能或字段非法时整体降级为无比例识别；返回仍是归一化 bbox，不新增毫米字段。Java 全量 724 项、0 失败、67 跳过；前端构建、`test:layout-reference-task`、`test:mixed-layout`、`MOCK_API=1 e2e:smoke` 与 `e2e:workflows` 通过。`e2e:preview-drag` 在既有「家具吸附」按钮等待处超时，未进入参考识别，真实 Qwen 精度与业务验收未执行。

2026-12-11 [FLOW-007 PR #93 评审修复](tasks/FLOW-007-product-scheme.md#2026-12-11-pr-93-评审修复csv-明细批注失败与搜索恢复) CSV 预览与下载改为同一服务端补全明细和价格；批注保存失败不再提前更新清单卡片，成功后才落本地状态；离开项目清单再返回时已打开的空间搜索会重建索引并保留关键词和结果。新增后端补全/预览接口测试与前端失败保存、搜索恢复回归。前端构建、批注/搜索/产品方案/权限/报价、主工作流、Java 734 项（0 失败、77 跳过）和独立 PostgreSQL 真实全流程通过；未部署。

2026-12-11 [FLOW-007 项目清单深度 QA 修复](tasks/FLOW-007-product-scheme.md#2026-12-11-项目清单深度-qa-修复与回归门禁) 修复项目内新增楼层后空间搜索仍用旧索引；Plan B、效果图和 Plan A/B 家具摘要读取失败不再伪装为空，改为显示错误、支持重试，并在方案状态未知时阻塞最终确认。同步更新 6 个旧 e2e 脚本，恢复动画等待、当前顶栏/分组页面、默认收起和登录后入口断言。客户批注 `@` 同时支持半角/全角和组合输入结束后的触发检测，并按方案 A 改为约 360px 宽、最高 224px 的悬浮二级列表，含缩略图、规格、数量和鼠标点击引用；不提供键盘选择。方案摘要移除底部“查看空间总览”入口，空方案页保留返回总览。生产构建、项目清单相关全部模拟回归、主工作流、3 个纯函数测试和 Java 732 项（0 失败、77 跳过）通过，独立 PostgreSQL 真实全流程再次通过。空间确认 0/1 与方案已确认的展示口径记为后续非阻塞 UX，PR 需说明。真实公共商品源/Qwen、多人并发、人工验收和部署未执行，未提交。

2026-12-11 [FLOW-007 项目清单客户批注引用空间商品](tasks/FLOW-007-product-scheme.md#2026-12-11-项目清单客户批注引用空间商品) 客户批注与需求备注分离，空批注显示操作提示，输入 `@` 只选择当前空间商品；每次引用按顺序显示普通编号，只有 `@商品名` 为紫色下划线并可打开原图三详情，重复引用、删除顺排、详情返回草稿、保存刷新和失效商品提示均保留。批注以结构化文本/商品块随画布和 `rooms.{zoneId}.customerComment` 确认快照保存，不进入效果图场景、不需要数据库迁移；明确保存去除重复 PUT，保存失败保留草稿，旧响应不能关闭新空间。纯函数和浏览器测试覆盖 HTTP UUID、换行、请求去重与延迟竞态并先红后绿；前端构建、批注/报价/分组/产品选型及独立构建主工作流通过，Java 716 项 0 失败、67 跳过。模拟 UI 回归外，已用独立 PostgreSQL、当前 Java JAR 和真实经销商会话完成浏览器保存/刷新/详情及数据库快照联调，临时环境已清理；人工验收和部署未执行，未提交。

2026-12-10 [WORKSPACE-008 项目清单专属默认收起](tasks/WORKSPACE-008-sidebar-collapse.md#2026-12-10-项目清单专属默认收起与横向按钮) 只有项目清单提供项目导航收起/展开，进入、刷新和重进默认收起，左上使用横向「项目导航」按钮；其他四类页面恢复正常侧栏且不显示控件，主内容不再为竖条让位。同步删除项目清单三处英文小标题与方案摘要底部说明并收紧布局。构建、侧栏/项目清单分组、项目楼层、产品选型和独立构建主工作流回归通过；真实后端联调、人工验收、部署未执行，未提交。

2026-12-10 [FLOW-007 项目清单跨楼层空间搜索](tasks/FLOW-007-product-scheme.md#2026-12-10-项目清单跨楼层空间搜索) 空间分组标题栏新增展开搜索，标题与控件同中心线、楼层文字内置、搜索与下拉同高，分组列仅由 276px 小幅增至 300px；原生楼层菜单改为同宽白底浅紫浮层，带当前勾选、悬停高亮、外部点击/Esc 关闭和键盘移动；按名称片段匹配当前项目全部楼层并按楼层升序；首次打开只读缓存各楼层空间索引，点击结果等待切层后复用现有空间选择，右侧需求、排版、商品和批注继续横向展示；分组行共同撑满剩余高度，无效果图时四列铺满且批注右侧不留空列，有效果图时恢复五列；笔记本视口下左侧卡片与右侧详情同高，长列表仅内部滚动，不反向撑高页面；分组标题恢复紧凑，搜索默认展示全部楼层与分组，分组默认全部收起并支持每组独立展开，选中后保留关键词、结果和选中项，右侧连续局部切换且页面不重挂载。排版备注卡、需求底部、商品详情提示和批注底部说明已删除；效果图读取绑定发起楼层，避免切层竞态。搜索纯函数与四楼层浏览器用例先红后绿；前端构建、项目清单导航、3D/效果图、项目楼层及独立新构建上的主工作流回归通过。真实后端联调、人工验收和部署未执行，未提交。

2026-12-08 [WORKSPACE-008 项目导航宽度区间与折叠](tasks/WORKSPACE-008-sidebar-collapse.md#2026-12-08-176px-紧凑侧栏与顶部折叠) 项目侧栏默认展开 176px，可拖区间固定 176–320px，向左到底保持默认值、向右到 320px 停止；右上角折叠按钮收起后侧栏为 0，内容区左上角显示竖向「项目导航」把手并让出 46px。宽度写入 localStorage 供刷新沿用；折叠状态不跨刷新保存，刷新后默认展开。需求标题行在 176px 下允许换行。新增侧栏专项并更新项目楼层宽度/持久化断言；构建、项目楼层、工作流、产品选型、项目清单导航和报价页回归通过。真实后端联调、人工验收和部署未执行，未提交。

2026-12-08 [FLOW-007 项目清单空间分组导航 A3](tasks/FLOW-007-product-scheme.md#2026-12-08-项目清单空间分组导航a3) 项目清单改为左侧导航 + 右侧详情：楼层下拉切换、点击分组后空间列表直接在组内展开并铺满整宽，点击空间只展示该空间详情；支持多个分组同时展开，展开第二个不会自动收起第一个，只有再次点击已展开分组才收起，收起只隐藏列表并保留详情。排版已确认且所有家具都选完商品的空间/分组稳定前置，不按修改时间排序；进入页面时上次选择不是有内容空间则切到第一个有内容空间，否则回退原选择/默认。分组导航采用撑满可用高度的固定卡片 + 内部滚动列表，支持鼠标滚轮，展开底部组自动滚入视野。加入 180ms 展开/收起过渡、分组/空间左侧强调线、箭头旋转和详情联动。每个楼层和每个分组分别记忆上次空间，楼层切换复用现有 activateFloor 并同步全局楼层树。新增分组导航单测与浏览器专项（TDD 先红后绿），构建、产品选型、工作流、报价页和项目楼层回归通过。当前只落 A3，A/B/C 布局切换尚未接入；真实后端联调、人工验收和部署未执行，未提交。

2026-12-08 [FLOW-007 方案清单合并与空间合计](tasks/FLOW-007-product-scheme.md#2026-12-08-方案清单合并与空间合计) 方案清单 CSV 预览与下载 CSV 同步按“楼层 + 空间 + 规格”合并商品行，数量累加；预览用 rowspan 合并空间单元格，每个空间后插入只含金额的空间合计，末尾保留商品合计。导出 CSV 用首行写空间名、后续行留空表达合并；缺价/零价商品不参与合计，不同规格 ID 不合并。新增前端分组单测与后端 CSV 断言（TDD 先红后绿）；前端构建、产品选型、工作流和 Java 全量 715 项（0 失败、67 跳过）通过。真实后端联调、人工验收和部署未执行，未提交。

2026-12-12 [TENANT-012 调整经销区下限保留项目原值](tasks/TENANT-012-pricing-modes.md#操作和计价规则) 同一计价方式下按本区下限与项目原值中的较高值计价。3001 连接真实后端和隔离库验证三账号清单单价从 150 到 160 再回到 150 元，预算和试算同步，历史报价不变。前端构建、模拟回归和 807 项 Java 测试通过。本地 8082 已更新，原库项目及经销区设置、报价摘要和动态数量核对一致。

2026-12-12 [TENANT-012 清单实时更新](tasks/TENANT-012-pricing-modes.md#清单实时更新) 已更新本地 3001 和 8082。经销商、负责人、协作者三个会话在 3001 对接隔离库真实后端，验证清单自动更新、重连补查和撤权停止推送。调价无弹窗、无新增动态，历史报价未变。前端构建及模拟回归、806 项 Java 测试通过。当前推送范围为单实例。

2026-12-12 [TENANT-012 主号负责的项目跟随经销区](tasks/TENANT-012-pricing-modes.md#操作和计价规则) 主号只保留经销区系数入口，员工负责人保留项目系数入口。主号接手后清除项目单独设置。3001 连接隔离库真实后端核对清单单价从 150 元变为 120 元，再随本区调至 130 元，已确认报价不变。前端构建、模拟回归和 804 项 Java 测试通过。已更新本地 8082，原库项目及本区系数、报价金额核对一致。

2026-12-12 [TENANT-011 工作区员工列表](tasks/TENANT-011-admin-by-dealer-area.md#2026-12-12-工作区员工列表) 工作区账号页和入口人数排除主号。新增员工搜索和开户弹窗，工作区设置移至列表下方。前端构建、3001 模拟接口回归和构建产物的工作区隔离测试通过。仅前端变更，未操作真实账号。

2026-12-12 [TENANT-012 经销区乘除计价](tasks/TENANT-012-pricing-modes.md) 已更新本地 3001 和 8082。经销商先选乘法倍数或除法毛利率，项目沿用方式和下限。切换方式后本区全部项目跟随新值，已确认报价保留。Java 802 项全部通过，前端构建和模拟回归通过。隔离库四个真实会话核对选品、预算、报价试算和权限。原库保留 ×1.2，等待主号首次确认。

2026-12-12 [TENANT-008 经销区只读监管](tasks/TENANT-008-dealer-oversight.md) 移除经销商监管授权与旧接口。管理员固定只读查看业务详情，报价、计价参数、毛利和报价动态均不可见。前端构建、模拟回归和 3001 连接隔离库的真实会话验证通过。Java 796 项中跳过的两组迁移测试已补跑通过。本地 8082 已更新。

2026-12-12 [TENANT-009 工作区设置](tasks/TENANT-009-data-entry-pricing.md#2026-12-12-工作区设置) 「工作区账号」将公共库和经销区系数合并为两行。详细规则按需展开，调高系数时提示受影响的项目。前端构建和本地 3001 模拟回归通过。

2026-12-12 [PROJECT-006 项目动态与时间线](tasks/PROJECT-006-project-activity.md) 已在本地 3001 验证。工作台显示最近 5 条，项目概览可翻阅完整记录，「查看全部」默认最近 30 天并支持自定义日期。隔离库使用 7 个真实会话验证跨区、报价动态授权、成员撤权和两项监管权限。原 Office 本地库已补录 86 条可核实的历史动态，保留 7 个项目和 6 个账号。前端构建、工作流和冒烟通过。Java 全量回归 800 项、7 项跳过，其余通过，最终版新增 2 项 PostgreSQL 动态回归通过。

2026-12-11 [TENANT-006 负责人创建项目](tasks/TENANT-006-project-members-and-sales.md#2026-12-11-负责人创建项目) 本经销区有查看权的项目负责人可创建项目，创建人担任新项目负责人。已在本地 3001 用隔离库真实会话验证创建、邀请和拒绝越权。前端构建及成员权限、小组指派模拟回归通过。Java 共 800 项，7 项跳过，其余通过。

2026-12-11 [TENANT-009 项目系数入口](tasks/TENANT-009-data-entry-pricing.md#2026-12-11-项目系数入口) 项目系数移至左下角「工作区中心」，选中项目后按权限显示入口，打开设置时才读取系数。前端构建、系数和账号中心模拟回归通过，并在本地 3001 用隔离库真实会话验证四种角色。

2026-12-11 [TENANT-011 经销商员工存量录入撤权](tasks/TENANT-011-admin-by-dealer-area.md#经销商员工存量录入撤权) 已应用到 3001 的原 Office 本地库。旧授权由迁移清除，已失效的授权位无法再打开商品维护入口。隔离库用浏览器验证经销商普通员工只读、专职录入员可保存双价、工厂已有授权保留。Java 共 799 项，7 项跳过，其余通过。

2026-12-11 [TENANT-011 按经销区管理账号](tasks/TENANT-011-admin-by-dealer-area.md) 已在本地 3001 验证。管理员按工作区管理主号及专职账号，普通员工由本区主号管理。经销商商品录入授权入口和接口已关闭，界面统一账号和用户名用语。前端构建及三项模拟回归通过。Java 797 项，7 项跳过，其余通过。

2026-12-11 [TENANT-010 项目负责人毛利查看修复](tasks/TENANT-010-rsku-price-validity.md#项目负责人毛利查看修复) 已在 Office 本地 3001 验证。已确认报价只向获授权的项目负责人显示商品毛利合计，原成本掩码、其他角色和导出权限保持。隔离库真实会话核对授权、撤权、六种身份和两处 Excel 导出。Java 795 项，7 项跳过，其余通过。前端构建、项目成员权限模拟回归通过。

2026-12-11 [TENANT-010 公共报价有效性](tasks/TENANT-010-rsku-price-validity.md) 已发布 RSDP 测试站报价补丁，Office 本地分支连接该站核对 13 个账号。两区项目价、业务员出厂价、目录售价、缺价拦截、授权与撤回、导出及历史快照符合主规则。Office 796 项后端测试、前端构建和 6 项模拟回归通过。未发布 Office 或生产环境。

2026-12-11 [TENANT-009 专职录入员、规格双价与项目计价](tasks/TENANT-009-data-entry-pricing.md) 已在分支完成本地验证和 RSDP 测试站公共商品报价联调。独立录入员维护售价和出厂价，经销区项目按出厂价和两级系数计价。协作者仅见计算结果，厂家业务员仅见已选规格出厂价。存量参考价保留为售价，出厂价待补。公共库开关和同款覆盖按项目归属区核验，方案明细区分出厂单价与项目单价并保留角分。Java 794 项、前端构建、17 个模拟回归通过。隔离库 13 个账号完成真实公共报价核对，覆盖多规格、两区系数、无可见出厂价、授权撤回、Chrome 页面和导出。未部署。

2026-12-11 [TENANT-008 经销区只读监管与授权](tasks/TENANT-008-dealer-oversight.md) 已在分支完成本地验证。系统管理员默认查看各区组织和项目进度，经销商主号分别决定是否开放业务、财务摘要。授权变更与敏感查询均有审计，不扩大项目操作权限。Java 770 项、前端构建及模拟回归通过，隔离 PostgreSQL 上用 11 个账号完成 119 次接口请求，并验证 Chrome 双会话授权与撤回。未部署。

2026-12-11 [TENANT-007 经销商小组与跨组项目协作](tasks/TENANT-007-dealer-teams.md) 已在分支实现小组管理、多组指派、跨组邀请。组长与项目负责人分别指定，后续调组不改变项目名单。后端 758 项、前端构建及 9 项模拟回归通过，临时 PostgreSQL 上 11 个账号完成 65 次真实接口请求，另以 Chrome 完成真实建组、指派和换组长验证。未部署。

2026-12-10 [TENANT-006 项目成员与厂家业务员权限](tasks/TENANT-006-project-members-and-sales.md) 分支已实现经销商员工连续邀请、负责人和主号移出、系统管理员开户及分配业务员可见范围。旧业务员须由管理员明确授权。隔离 PostgreSQL 和 Java 测试 745 项通过，真实登录 10 个账号完成 49 次接口请求，前端构建及 10 项模拟回归通过。未部署。

2026-12-10 [LAYOUT-052 实测反馈：删除提示与参考家具保留](tasks/LAYOUT-052-selection-measurements.md) 空间设计测距中 Delete/Backspace 现在复用测距操作条提示“测距中不能删除空间，Esc 退出测距后可删除”。产品选型从参考原图摆位进入测距时，不再让识别家具随面板一起消失：编辑状态挂起，家具线稿保留为只读且可作为测距端点，Delete 不删除，Esc 或再点测距后恢复原参考面板；测距中主动重开参考摆位仍退出测距且不被旧快照覆盖。构建、三项纯函数、六项核心 UI 专项及差异检查通过；额外 `e2e-reference-layouts` 停在早期“选择空间 测试会议室”按钮等待，未进入本轮路径，不记为通过。真实画布待用户复测，改动未提交。

2026-12-10 [LAYOUT-052 PR #84 三轮评审六项修复](tasks/LAYOUT-052-selection-measurements.md) 空间设计测距中 Delete/Backspace 不再删除房间；测距进入校准的恢复标记在应用或取消时消费，避免后续独立校准误回测距。布置区画布与列表选择统一清理异类目标，列表不保留旧拖动草稿；Shift 多选设施时清除旧家具/通道/标注/布置区，Delete 只作用于当前设施。参考原图摆位与测距双向互斥；闭合环面积重叠的 0 mm 标注改取最大真实交集内点，不再使用任意边端点。第 5 点 L 型桌内角命中问题保持待定、未修改。构建、两项纯函数、六项相关 UI 专项及 `git diff --check` 通过；真实画布待用户实测，改动未提交。

2026-12-10 [LAYOUT-052 PR #84 二次评审三项修复](tasks/LAYOUT-052-selection-measurements.md#2026-12-10-pr-84-二次评审旋转轮廓跨房间与通道回选) 家具测距改用 `furnitureFootprintRings` 真实旋转轮廓，修复 45° 家具到点误读 0；环↔折线补完全包含判 0。切换 `designZoneId` 清空测距起点、预览、读数和高亮但不退出工具；连续复制通道后 Esc 同时恢复最后通道选中与详情卡。新增两项几何单测、双房间浏览器断言和最后通道详情断言，`e2e-channel-copy` 合成菜单改为显式 MouseEvent。构建、两项纯函数、产品选型测距、通道复制、空间设计测距与空间核对回归、`git diff --check` 通过；真实画布待用户实测，改动未提交。

2026-12-10 [GEOM-020 空间设计测距实时轨迹与辅助线](tasks/GEOM-020-review-underlay-measure.md) 空间设计两点标尺复用产品选型的即时反馈：首点立即显示，无需按住鼠标即可看到实时虚线和距离；悬停与第二点点击共用 8px 水平/垂直吸轴，斜向显示两条灰色投影，吸轴后仅保留绿色轴向辅助线，定稿、Esc 和指针离开清理预览。两项纯函数、`pnpm build`、`e2e-review-measure`（新增水平/斜向预览与 Esc 断言）、`e2e-space-review`、`e2e-measure-anything`、`git diff --check` 通过；水平/斜向截图已核对，真实手感待用户实测，改动未提交。

2026-12-10 [GEOM-020 校准与测距复用编辑轮廓提示逻辑](tasks/GEOM-020-review-underlay-measure.md) 尺寸校准和测距的提示、引导及取消按钮从画布浮层移到工具栏下方，直接复用编辑轮廓的 `contour-edit-bar`；激活期间持续显示，校准/测距时隐藏选择工具的比例与旋转栏，只保留当前工具的一条操作栏。未校准引导、分步操作提示与过近错误仍在同一条内替换，错误 2.6 秒恢复；读数和校准长度输入仍定位在画布。`pnpm build`、`e2e-review-measure`（新增操作条位置及单条断言）、`e2e-space-review` 通过，相关截图已人工核对；未提交。

2026-12-10 [GEOM-020 空间设计工具栏顺序调整](tasks/GEOM-020-review-underlay-measure.md) 按截图反馈将「尺寸校准、测距」移到原「编辑轮廓」位置，完整顺序为「选择 / 缩放、拖动画布｜尺寸校准、测距｜编辑轮廓、画新空间、合并空间、剔除区域」；复用既有竖向分隔线，后续工具依次右移，不改按钮行为。`pnpm build`、`e2e-review-measure`（新增完整顺序及两条分隔线断言）、`e2e-space-review` 通过，`toolbar-order.png` 已人工核对；改动未提交。

2026-12-10 本机工作树前后端对应调整：3001 仍为 `rsdp-office-canvas-clearances/frontend`，其 `.env` 已配置 `VITE_DEV_API_PROXY_TARGET=http://127.0.0.1:8089`，本次以该目标重启后生效；8089 为同工作树 Java 后端，健康检查 UP。3000 主目录前端与 8082 主目录后端未停止或改配。3001 `/api/auth/me` 与 8089 直接请求均返回相同的 401 未登录响应，干净浏览器可挂载登录页且无运行异常。原 3001 白屏控制台为 `ERR_CACHE_READ_FAILURE`，原标签页仍需停用缓存并硬性刷新；本次未改业务代码、未提交。

2026-12-10 [LAYOUT-052 测距点击提示与横纵吸附辅助线](tasks/LAYOUT-052-selection-measurements.md) 按实测反馈移除测距按钮原生悬停 `title`，改为点击显示说明、3 秒自动消失，重复点击重新计时。两点标尺实时轨迹新增屏幕水平/垂直投影：斜向同时显示两条灰色辅助线，接近轴线 8px 内自动吸附并将对应轴绿色加粗；视图旋转按屏幕方向计算，对象净距逻辑不变。两项纯函数、`pnpm build`、`node scripts/e2e-measure-anything.mjs`、`node scripts/e2e-space-review.mjs`、`node scripts/e2e-review-measure.mjs` 通过，提示与辅助线截图已查看；真实手感待用户实测，改动未提交。

2026-12-10 [LAYOUT-052 测距首点即时反馈与悬停预览](tasks/GEOM-020-review-underlay-measure.md) 按实测反馈修复产品选型页必须两点都点击才出现标记的问题：第一个底图坐标点单击后立即显示圆点，对象端点保留绿色描边；鼠标移动显示预览虚线与实时距离，两点标尺预览与最终点击共用吸轴，对象到悬停点实时求最短距离；第二点定稿，Esc 清空待定与预览，首点未移动不显示 0 mm 假读数。已重跑两项测距纯函数、`pnpm build`、`node scripts/e2e-measure-anything.mjs`、`node scripts/e2e-space-review.mjs`、`node scripts/e2e-review-measure.mjs` 并查看首点/预览截图；真实画布手感仍待用户实测，改动未提交。

2026-12-10 [GEOM-020 空间核对页底图测距与尺寸校准改名](tasks/GEOM-020-review-underlay-measure.md) 新增「测距」工具量底图上桌椅等图案：与尺寸校准共用采点链路，轮廓层与测距层交互隔离；第二点 8px 内自动水平/垂直吸轴，读数给单向长度或宽深+斜距，只读不写库。未校准不给假读数，画布顶部提示条依次承载校准引导（一键校准后自动回到测距）、操作提示与失误错误（过近点击，2.6 秒自动恢复），三态同一位置就地替换。「两点校准」UI 统一改名「尺寸校准」。同一两点标尺并入产品选型页「测距」单入口：端点自动识别对象或底图坐标点，支持对象净距、两点标尺（宽深+斜距）、对象到点距离，两点间吸轴以屏幕方向为准；按用户定稿，点空白不再退出测距，退出改为 Esc 或再点按钮，再点开始新一次测量。另按实测反馈修复测距平行边标注落点：等距时优先重叠段中点，读数不变、标注线落在可视中部。纯函数测试、`e2e:review-measure` 新专项、`e2e:space-review`、`e2e:measure-anything`（含量底图段）、`e2e:workflows`、冒烟、构建与 `git diff --check` 通过；真实图纸人工验收待执行，改动未提交待用户实测确认。

2026-12-10 [LAYOUT-052 测距墙吸附坐标修复与通道高亮](tasks/LAYOUT-052-selection-measurements.md#2026-12-10-墙吸附坐标修复通道高亮与覆盖优先) 修复两个实测问题：墙吸附此前对指针坐标做了多余的 y 翻转（指针与多边形同属渲染坐标系），真实画布永远超容差测不到墙；通道测距高亮用 Tailwind ring 类组合未生效，改为内联绿色实线边框。新增命中优先级：点击距墙边 16px 内时通道/布置区让位给墙，家具/设施/建筑标注仍优先。`e2e:measure-anything` 扩展为五组场景（含贴墙通道覆盖测墙、通道变绿），纯函数测试、构建、`e2e:workflows`、冒烟、`git diff --check` 通过；真实多空间画布人工验收待执行。

2026-12-09 [LAYOUT-052 测距泛化为任意两对象并支持墙体吸附](tasks/LAYOUT-052-selection-measurements.md#2026-12-09-任意两对象测距与墙体吸附-pr-84-评审修复) 修复 PR #84 评审问题：踢脚线（折线设施）此前被登记为测距端点但不在目标清单，导致无读数。测距目标几何泛化为闭合环 + 开口折线，踢脚线可测；墙体按边拆为独立目标，点哪面墙测哪面，点击带 16px 吸附，被测墙边绿色描边。纯函数测试、新增 `e2e:measure-anything` 专项（踢脚线↔家具、家具↔墙、踢脚线↔墙）、前端构建、`e2e:workflows`、冒烟、`git diff --check` 通过；真实多空间画布人工验收待执行。

2026-12-08 LAYOUT-052 按设计师反馈收敛为一次性测距：点击「测距」后依次点击两个物体，显示最短净距与贴合图形边缘的绿色描边；下一次点击清除并退出。清理旧版自动最近、多选上限、常驻连线入口与存储操作，保留旧空间 `measureLinks` 字段类型以兼容已有数据。前端构建、测距纯函数测试、`git diff --check` 通过；真实画布逐类点击和视觉验收待执行。详见 [任务记录](tasks/LAYOUT-052-selection-measurements.md)。

2026-12-10 [CAT-013 本地 main 合并选品与搜索](tasks/CAT-013-catalog-selection-tray.md#本地-main-同步两库搜索与规格推荐) 四种办公桌进入商品库时带入桌型关键词，可切换至尺寸推荐；其他家具位置沿用规格推荐。

2026-12-10 [CAT-017 高管桌搜索与去选品](tasks/CAT-017-office-local-keyword-search.md#2026-12-10-高管桌搜索与去选品) 两个入口均支持按桌型匹配在售商品。隔离接口接真实公共目录并重放可见本地商品，搜“高管桌”返回本地 10 款、公共 8 款。主管桌和总裁桌分别命中 23 款和 11 款。前后端及浏览器回归已通过，尚未部署。

2026-12-10 [CAT-017 公共商品搜索联想](tasks/CAT-017-office-local-keyword-search.md) 商品库和去选品的输入联想支持两库，直接回车查原词。隔离 Office 接口连接真实公共目录，核对 425 款公共、66 款本地商品，两种职员桌叫法均命中公共 7 款、本地 8 款。Java 全量、前端构建和模拟 UI 回归通过，尚未部署。

2026-12-10 [CAT-017 职员桌搜索与去选品](tasks/CAT-017-office-local-keyword-search.md) 已修复按分类选项漏掉“职员台”的问题。本机 66 款在售本地商品只读核对，4 个搜索词各命中 8 款，其中 5 款有 1200 × 600 mm 规格。Java 全量、前端构建和模拟 UI 回归通过，线上账号选品待验收。

2026-12-09 [PR #75 会话与缓存完整性加固](tasks/CAT-023-local-product-shelf.md#2026-12-09-pr-75-会话与缓存完整性加固) 跨标签页登录/退出会通知其他页面重新鉴权；账号切换立即作废旧列表、筛选与工作区状态请求。普通查询先作废旧快照，facets 按关键词指纹保存，选品搜索只请求一次；401 登录回跳统一由路由解析 base。普通与 `/office` 生产构建及四组模拟 UI 回归通过，真实后端双标签联调未执行。

2026-12-08 [PR #75 跨账号 401 复审](tasks/CAT-023-local-product-shelf.md#2026-12-08-pr-75-跨账号-401-复审) 401 后先核对请求会话代次，再复核当前登录账号；旧请求迟到不影响新账号，确实失效才跳转登录。模拟 UI 覆盖跨账号、迟到响应与会话失效，真实双标签联调待验证。

2026-12-08 [PR #75 筛选重置与会话失效](tasks/CAT-023-local-product-shelf.md#2026-12-08-pr-75-筛选重置与会话失效) 清空条件统一清除关键词、分类、颜色、高级筛选和页码，再发起一次查询；初版 401 处理加入登录失效提示，后续跨账号复审补上身份核对。独立预览的商品筛选模拟回归与前端构建通过，真实登录过期联调待验证。

2026-12-08 [PR #75 商品浏览缓存复审](tasks/CAT-023-local-product-shelf.md#2026-12-08-pr-75-浏览缓存复审) 本地商品列表按账号恢复并后台刷新，选品请求匹配当前查询，搜款过期后提示重新提交。生产构建、模拟 UI 回归和 Java 商品查询专项通过，真实账号和服务联调待验证。

2026-12-08 [DEPLOY-008 Jenkins 私有仓库 SSH 拉取](tasks/DEPLOY-008-jenkins-private-repo-ssh.md) 已切换专用 SSH 部署密钥，测试任务第 30 次构建 SUCCESS 并部署 ff9b042f960c；Java 647 通过、67 项数据库环境门控跳过，镜像与备份校验、五容器健康和公网匿名鉴权通过。真实登录因引导密码与现有账号不匹配未验证通过；部署前后 13 个账号身份/密码哈希/状态一致，未重置密码。正式环境容器不变，原有本地未提交改动保留。

2026-12-08 [DEPLOY-005 测试项目复用](tasks/DEPLOY-005-test-environment.md) 将指定的「中山目鹿 / 1F」独立复制到第 2、3 组，保留 15 个空间、图纸、比例及建筑标注，不带家具布局或选品。8 个账号真实 API 访问、跨组隔离、几何一致性及两个负责人真实只读浏览器验证通过；各组 lead 任负责人，designer/factory 任协作者。已备份，原项目浏览器会话并发清空选品的记录见任务；未改应用代码、推送或重启服务。

2026-12-08 [DEPLOY-005 测试账号扩充](tasks/DEPLOY-005-test-environment.md#2026-12-08-增加第-23-组测试账号) 在已部署测试站新增后缀 2、3 的两组账号，共 8 人，加上原组共三组；新组各有独立工作区，沿用原角色和用户指定密码。测试库备份、8 个账号真实 HTTPS 登录/身份/项目隔离/退出验证通过，原账号数据保留；未改应用代码、推送或重启服务。

2026-12-08 [CAT-024 经销商共用商品库](tasks/CAT-024-shared-dealer-catalog.md) 已发布测试站 `363be5110a51`，Jenkins #32 SUCCESS。三组 12 个账号共用原 23 件商品（22 上架、1 下架），跨账号新增、修改参考价、上下架、版本及维护权限校验通过；项目仍按组隔离。原商品/规格/图片、项目和账号数据摘要保持一致。Java 本机全量 723 项、0 失败、7 项旧存储环境门控跳过，69 项 PostgreSQL 用例实跑；前端构建、工作流/冒烟模拟 UI 和真实浏览器通过。正式环境未发布，[PR #85](https://github.com/Chen-Minghuan/rsdp-office/pull/85) 待合并；本地测试使用最新 test 分支并重启。

2026-12-10 [CAT-013 PR #65 合并修复](tasks/CAT-013-catalog-selection-tray.md#2026-12-10-pr-65-合并修复) 适配推荐复用已保存的画布修订，较新草稿才写入。详情返回保留浏览模式、分类和家具目标。推荐卡补齐组合及两类收藏入口。前端构建、选品与楼层竞态、筛选、组合、主流程和冒烟模拟 UI 通过。

2026-12-08 [SYNC-002 main/test 差异补齐](tasks/SYNC-002-main-test-backfill.md) 整合 test 中的路由名称兼容、静态前端地址构建参数及测试部署文件和记录。前端构建、工作流/冒烟/楼层/产品选型模拟 UI、Compose 渲染通过。按用户要求统一远程 main/test 并快进本地 main，保留本地未提交改动；分支交付结果与验证边界见任务记录。本次未执行服务器部署或真实业务验收。

2026-12-07 [LAYOUT-012 工具栏弹层关闭](tasks/LAYOUT-012-layout-dimensions.md#2026-12-07-点击画布关闭工具栏弹层) 设计画布的「建筑标注」「布置区」「设施标注」弹层点击画布自动关闭，点击弹层内部或工具栏按钮保持打开；通道与楼层参考图弹层保留自身交互。前端构建、布置区/设施标注与建筑标注模拟 UI 通过，并补充三类弹层开关断言；`e2e:channel-copy` 在 Ctrl+左键条带步骤超时，已用还原本轮工具栏改动后的基线复现，属既有问题。真实后端联调与部署未执行。

2026-12-07 [LAYOUT-047 组合模式尺寸弹窗](tasks/LAYOUT-047-meeting-furniture-reference.md#2026-12-07-组合模式操作列不溢出尺寸弹窗) 会议自动组主桌尺寸弹窗的组合操作列改为文档流，底部删除等按钮不再溢出；单空间模拟 UI 断言组合模式操作列为文档流且全部控件位于弹窗内，家具多选断言普通模式仍为绝对定位。构建、家具多选、单空间、模块推荐、产品选型、工作流与模拟冒烟通过；预览拖动停在既有推荐页签超时，布局规划停在既有购物车撤销断言。模拟 API，真实后端联调未执行。

2026-12-07 [GEOM-019 尺寸弹窗内快捷键](tasks/GEOM-019-undo-redo-shortcuts.md#2026-12-07-尺寸弹窗内快捷键) 家具尺寸弹层打开时，Delete/Backspace、Ctrl+Z / Ctrl+Y 由弹层自身处理并作用于当前对象；单件宽深与「当前占地」随撤销/恢复同步，批量保留输入，对象被历史移除时静默关闭。前端构建、`e2e:delete-modules`、`e2e:multi-furniture`、`e2e:single-space`（新增组合模式控件边界）、`e2e:module-recommendations`、`e2e:product-scheme`、`e2e:space-obstacles`、`e2e:layout-regions`、`e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 通过（均拦截 API）；`e2e:preview-drag` 停在既有推荐页签超时，`e2e:layout-planning` 停在既有购物车撤销断言；真实后端联调、人工验收、独立 lint/typecheck 未执行。

2026-12-07 [LAYOUT-043 参考面板期间保持画布编辑](tasks/LAYOUT-043-reference-and-mixed-layout.md#2026-12-07-参考编辑期间保留已有家具操作) 「参考原图摆位」打开后移除全屏指针遮罩与提前返回，已有排版家具仍可选中、拖动、框选、删除并撤销恢复，参考标记操作不变；删除/旋转按选中对象路由，单击家具不再误切产品选型，滚轮缩放与中键/空格平移保持。前端构建、家具吸附/组合布局/参考任务单测及删除模块模拟 UI 通过；`e2e:preview-drag` 通过新增断言后停在既有 `tab-style-recommendation` 超时。模拟 API，真实后端联调与部署未执行。

2026-12-07 [LAYOUT-052 画布操作提示精简](tasks/LAYOUT-052-canvas-hints-polish.md) 产品选型页工具栏隐藏「吸附」；选中家具操作条常显「旋转 90°（空格）」；设施标注弹层提示改为同行括号，电源/弱电提示精简为「拖出标记色块」。PR #80 合并版本前端构建、产品选型模拟 UI 与浏览器专项通过，验证吸附显隐/切换、空格实际旋转及五类设施提示同行，并核对弹层截图；真实联调与人工业务验收未执行。

2026-12-07 [CAT-023 商品价格仅显示金额](tasks/CAT-023-price-display-only.md) 商品库卡片、组合明细、规格区、本地商品列表和后台列表去掉「参考价/销售价/公共销售价」前缀与多规格「起」，只保留 ¥ 金额；详情页和收藏夹保留来源角标，商品库卡片与组合明细移除来源标识。报价列头和缺价占位保留。纯前端改动，前端构建、产品选型、商品筛选和生产构建主工作流模拟回归通过；报价 Excel 表头与收藏夹本地商品价格仍受后端生成逻辑和数据字段限制。

2026-12-07 [CAT-023 PR #72 合并与需求对齐](tasks/CAT-023-local-product-shelf.md#2026-12-07-pr-72-合并与需求对齐) 用户确认合入本地商品上下架与已下架删除；项目规则、产品需求、架构及入口已对齐。删除禁止同步回导和并发旧版本拒绝已通过数据库复审；含本地价格展示改动的整合候选构建、上下架/删除专项及工作流模拟 UI 通过。原有未提交修改保留，未部署或重启业务服务。

2026-12-07 [CAT-023 PR #72 删除墓碑与并发保存](tasks/CAT-023-local-product-shelf.md#2026-12-07-修复删除后同步重导与并发保存) 修复两条评审问题：同步商品删除后写墓碑，`needsSync`/`apply` 跳过墓碑，源端 revision 变化不再重导并默认上架；`shelf()`/`delete()` 与保存、同步统一工作区 advisory lock，保存 UPDATE 增加 revision 条件，堵住“保存先读、下架先提交”的双成功窗口。Java 全量 683 项 0 失败 0 错误 67 跳过；两个 Postgres 专项在临时 pgvector/pg16 上实跑 21 项全通过。前端未改动、未执行 pnpm build，真实业务联调未执行。

2026-12-07 [LAYOUT-051 参考面板接管侧栏与线稿图例](tasks/LAYOUT-051-reference-panel-sidebar.md) 参考原图摆位打开时隐藏页签、方案一入口与分隔线，关闭后恢复；方案一/方案二分区，参考入口移至参数区底部。标注功能与图例默认未选，图例改为含名称与毫米尺寸的线稿卡片，未选类型/图例时拦截识别。前端构建、预览拖动、工作流、模拟冒烟、模块推荐、单空间及三项算法检查通过；排版规划停在既有撤销选品断言，参考排版/尺寸脚本未进入复核页（历史脚本入口不一致）；真实模型与服务验收未执行。

2026-12-07 [PROJECT-005 项目图片单张限制](tasks/PROJECT-005-floor-reference-images.md) / [FLOW-004 一键复核提示优化](tasks/FLOW-004-review-gate-and-batch-confirm.md) 新建与编辑办公项目弹窗的「参考图片」更名为「项目图片」，限制仅可上传 1 张（已有图片时按钮保持并显示「替换项目图片」），图片上传期间禁用「保存修改」「创建项目」并拦截提交；存量多图项目编辑时提示保留 1 张并提供「保留此图」快捷按钮及提交前拦截，后端同步限制项目图片上限为 1 张，楼层参考图保留 10 张上限不变；空间核对「一键复核」将未校准尺寸空间合并为单条「请先进行空间校准」，并合并当前画布几何/边界重叠校验避免误报「全部空间此前已完成复核确认」。Java 全量 719 项、0 失败、68 项环境门控跳过；前端 `pnpm build`、消息格式单测、`e2e-project-images.mjs`、`e2e:floor-references`、`e2e:space-review`（模拟 API）及 `git diff --check` 通过；真实后端联调与人工页面验收未执行，未部署。

2026-12-07 [FLOW-007 PR #71 合并版本验证](tasks/FLOW-007-product-scheme.md#2026-12-07-pr-71-与最新主分支整合) 单件匹配预览与最新主分支完成整合，保留底部栏悬停子项/价格展示及拖动期间撤销保护；本地第二规格、商品主档透传和跨组多选修复已复核。合并版本构建、产品方案/选品栏/删除模块/工作流/冒烟模拟 UI 及两项状态单测通过；Java 703 项、0 失败、56 跳过。真实商品源和数据库联调、人工业务验收及部署未执行。

2026-12-04 [FLOW-007 自选组合面板只读化](tasks/FLOW-007-product-scheme.md#2026-12-04-自选组合面板改为只读查看与应用) 产品选型「自选组合」移除重命名/删除、添加商品、数量编辑与单项移除、自动保存提示，改为只读查看与应用；数量以静态文字展示，组合维护统一在商品库完成。产品选型也不再加载组合面板用的商品目录。前端构建、产品选型、组合、收藏页、工作流与模拟冒烟通过。模拟 API，真实联调未执行，未提交、未部署。

2026-12-04 [FLOW-007 收藏来源隐藏换规格与相近尺寸入口](tasks/FLOW-007-product-scheme.md#2026-12-04-收藏来源隐藏换规格与相近尺寸入口) 产品选型页项目/个人收藏夹发起的商品，无匹配时只保留「选其他家具」；组合等其他来源行为不变。`e2e:product-scheme` 先复现按钮仍存在再转绿；构建、收藏页、工作流与模拟冒烟通过。模拟 API，真实联调未执行，未提交、未部署。

2026-12-04 [FLOW-007 应用目标同尺寸合并](tasks/FLOW-007-product-scheme.md#2026-12-04-应用目标同尺寸合并) 匹配面板将同品类、同宽深、同待选状态的多件家具合并为一个目标行，显示数量徽标、「共 N 个位置」和「已选择 ×N」；同品类不同尺寸仍分行，点击合并行选中组内全部家具，确认和后端范围不变。新增分组单测与 `e2e:product-scheme` 断言（旧产物 2 行失败、构建后 1 行通过）；前端构建、收藏页、工作流和模拟冒烟通过。无接口/数据库改动，真实联调未执行，未提交、未部署。

2026-12-04 [FLOW-007 单件应用忙状态按卡片隔离](tasks/FLOW-007-product-scheme.md#2026-12-04-单件应用忙状态按卡片隔离) 修复点击一个收藏商品应用后所有收藏卡片都显示「应用中…」：根因是全局 `applicationBusy` 被每张卡片共用；新增 `applyingRspuId`，仅被点击商品显示忙文案，其他卡片保持原按钮并统一禁用防并发。`e2e:product-scheme` 先复现 2 个忙文案再修复为 1 个，前端构建、收藏页、工作流与模拟冒烟通过；真实联调未执行，未提交、未部署。

2026-12-04 [FLOW-007 收藏商品详情当前页弹窗](tasks/FLOW-007-product-scheme.md#2026-12-04-收藏商品详情当前页弹窗) 产品选型项目/个人收藏夹的「查看详情」改为当前页弹窗（公共与本地商品、规格切换、Esc/遮罩关闭、焦点返回），不再跳转独立详情页；弹窗内应用沿用单件匹配预览确认，不直接写入。收藏中心页保持原跳转。前端构建、`e2e:product-scheme`（TDD 先红后绿）、`e2e:favorites-page`、独立端口工作流与模拟冒烟通过；真实联调未执行，未提交、未部署。

2026-12-04 [FLOW-007 单件商品目标匹配与双状态预览](tasks/FLOW-007-product-scheme.md#2026-12-04-单件商品目标匹配与双状态预览) 收藏与组合明细的单件商品改为「只读匹配预览 → 用户确认 → 绑定」，未选家具也可进入并高亮可应用的待选家具；有匹配不再重复展示范围，无匹配展示允许范围、原因和补救入口。新增 `preview-targets` 只读接口（`EDIT`、版本/规格校验），预览零写入，确认仍走 `module-products` 由后端复核；混合组只预览待选成员，规格与预览原子更新，慢响应和改选竞态已处理。Java 全量 646 项 0 失败（41 项环境门控跳过），前端构建、`e2e:product-scheme`、选品栏、单空间、多家具、组合、工作流和模拟冒烟通过（浏览器用例均拦截 API）。真实后端联调未执行（8082 需在 IntelliJ Rerun 后再验收有/无匹配与绑定回读），未提交、未部署。

2026-12-03 [FLOW-007 方案收藏夹展示优化](tasks/FLOW-007-product-scheme.md) 项目/个人收藏夹未选家具提示统一为「请先在画布或下方家具列表中选择家具，再点击『应用到当前家具』」；个人收藏夹改为当前文件夹触发器加浮层列表（含数量与选中勾选），移除面板内新建收藏夹入口，收藏中心新建能力保留；项目收藏夹标题直接展示当前项目名并随项目切换，去掉「（当前项目）」后缀与账号可见说明，收藏数据逻辑不变。前端构建与 `e2e:product-scheme` 模拟回归通过，含项目切换后名称与收藏商品联动断言；真实后端集成未执行。

2026-12-07 [GEOM-019 撤销恢复快捷键](tasks/GEOM-019-undo-redo-shortcuts.md#2026-12-07-拖动对象期间禁用历史操作) 设计画布拖动对象期间撤销/恢复按钮与 Ctrl+Z / Ctrl+Y 一起停用，松手提交后恢复；空间核对拖动轮廓时同样停用，快捷键与按钮共用顶点和辅助线清理。两处画布均在原生模态对话框打开时停用快捷键，并补齐相应用例。前端构建、`e2e:space-review`、`e2e:delete-modules`、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:multi-furniture` 通过（均拦截 API）；`e2e:preview-drag` 在还原 main 源文件后仍失败（`tab-style-recommendation` 超时），属既有问题；真实后端联调、人工验收、独立 lint/typecheck 未执行。

2026-12-04 [GEOM-019 撤销恢复快捷键](tasks/GEOM-019-undo-redo-shortcuts.md)：空间核对和产品选型画布支持 Ctrl+Z 撤销、Ctrl+Y 恢复，按钮提示同步快捷键；输入框、弹层、3D 白模、描点/画区及 `inert` 忙碌态不响应，组合键与空历史不消费事件。前端构建、`e2e:space-review`、`e2e:delete-modules`、`e2e:workflows` 和 `MOCK_API=1 e2e:smoke` 通过，浏览器均拦截 API；真实后端联调、人工验收、独立 lint/typecheck 与统一 CI 未执行。
2026-12-07 [CAT-013 去选品优先已选位置](tasks/CAT-013-catalog-selection-tray.md#2026-12-07-去选品优先已选位置与画布子项切换) 产品选型「去选品」优先进入当前选中的底部位置（组内单件只带该件），未选时按原顺序；悬停子项点击后底部卡片同步切换；同组混合选择时，详情提示将替换的已选商品数量。前端构建、选品与切层、单空间、产品方案、工作流和模拟冒烟通过；真实后端联调未执行。

2026-12-04 [CAT-013 画布保留选品快照价格](tasks/CAT-013-catalog-selection-tray.md#2026-12-04-画布保留选品快照价格) 画布响应不再裁除公共商品快照价格，底部槽位在商品缓存未命中时回退显示快照价，方案确认与效果图仍按实时规格核验。Java 全量 669 项通过、55 跳过；旧快照需重新选品后才有价格。

2026-12-04 [CAT-013 产品选型子项悬停展开](tasks/CAT-013-catalog-selection-tray.md#2026-12-04-产品选型底部栏子项悬停展开) 多子项悬停弹层扩展到产品选型底部槽位，画布模式点选子项直接选中该件家具。前端构建与选品模拟回归通过；代码未提交，真实后端联调与人工验收未执行。
2026-12-07 [FLOW-004 PR #58 合并与边界修复](tasks/FLOW-004-review-gate-and-batch-confirm.md#2026-12-07-pr-58-合并与边界修复) 补齐大坐标下的前后端重叠容差、重叠模板预览及项目清单复核提示。家具复制保留名称并归组，复制件待选品。参见 [CAT-013](tasks/CAT-013-catalog-selection-tray.md#2026-12-07-pr-58-复制家具保留名称)。

2026-12-07 [FLOW-004 PR #60 合并与旧凭据重验](tasks/FLOW-004-review-gate-and-batch-confirm.md#2026-12-07-pr-60-合并与旧凭据重验) 已合入底部选品操作区、空间重叠门禁与方案失败原因；补齐旧凭据失效、批量复核重验及后端阶段校验，恢复两段空间编辑 UI 覆盖。最终工作区前端构建、空间核对/选品栏/工作流/模拟冒烟通过；Java 全量 695 项、0 失败、56 跳过，558 个文档相对文件链接与差异检查通过。原有 57 个本地改动文件保留；未推送、重启业务服务或执行真实数据库验收。

2026-12-07 [GEOM-007 PR #53 顶点吸附与轮廓编辑](tasks/GEOM-007-free-contour-transform.md#2026-12-07-pr-53-顶点吸附与轮廓编辑) 已合并顶点横纵吸附、选中高亮和删除，编辑手柄置顶避免重叠误选及尺寸遮挡。修复空间专项误点首页及工作流首次加载计数时序。最新 main 合并候选构建、空间专项、工作流和模拟冒烟通过；真实图纸和数据库业务验收未执行。

2026-12-07 [CAT-013 PR #63 公共商品自由选品](tasks/CAT-013-catalog-selection-tray.md#2026-12-07-pr-63-公共商品自由选品) 商品详情可直接绑定推荐列表外的合格公共规格，保留旧请求兼容、精确主档核验、本地同款覆盖及缺参校验。Java 全量、前端构建和模拟 UI 回归通过，真实 RSDP 业务联调待执行。

2026-12-07 [PROJECT-005 PR #62 合并复核](tasks/PROJECT-005-floor-reference-images.md#2026-12-07-pr-62-合并复核) 楼层参考图悬停预览与侧栏防溢出完成复核，与主分支整合仅需解决进度文档冲突。独立检出构建、预览定位单测及楼层参考图、项目楼层、产品选型模拟 UI 通过；未执行真实后端或真实设备验收。

2026-12-04 [PROJECT-005 楼层参考图悬停预览](tasks/PROJECT-005-floor-reference-images.md#2026-12-04-楼层参考图悬停预览) 画布工具栏参考图缩略图复用商品库 `ProductImagePreview`，悬停显示视口级完整大图，保留单列滚动、弹层高度联动及新标签打开原图；同分支修复长内容导致侧栏横向溢出。前端构建、图片预览定位单测、楼层参考图/项目楼层/产品选型/主工作流模拟 UI 与模拟冒烟通过；触摸分支为合成事件验证，未执行真实后端或真实设备验收。

2026-12-07 [LAYOUT-012 PR #61 合并复核](tasks/LAYOUT-012-layout-dimensions.md#2026-12-07-pr-61-合并复核) 尺寸弹窗 Enter 快捷应用与最新主分支整合，仅解决进度文档冲突并保留双方记录。独立检出构建、单空间和家具多选模拟 UI 回归通过；未执行真实后端联调或部署。

2026-12-04 [LAYOUT-012 尺寸弹窗 Enter 应用](tasks/LAYOUT-012-layout-dimensions.md#2026-12-04-尺寸弹窗-enter-应用) 单件和批量尺寸弹窗支持按 Enter 应用，保留越界校验、无变化不写回和撤销语义；旋转角度与图例替换不会被尺寸快捷键误触。补齐组合键、输入法组字、重复按键、批量应用及失败保留原几何断言。前端构建、单空间、家具多选、模块推荐、工作流和模拟冒烟通过；浏览器用例使用本机 Chrome 和模拟 API，未执行真实后端联调，无 Java/CAD 改动。

2026-12-04 [CAT-013 选品列表改用框式推荐](tasks/CAT-013-catalog-selection-tray.md#2026-12-04-选品上下文改用框式推荐) 选品入口默认进入框式推荐视图（按 `module-recommendations` 聚合卡片，显示适配度/匹配原因/适配规格数），点底部槽位切换家具；用户可退出推荐视图回到普通 `/products/browse`，搜索框、分类、颜色、组合、收藏夹、公共库开关在选品上下文里全部保留。详情页规格面板只保留推荐核验通过的规格，"选择该商品"沿用服务端校验。前端构建、`e2e:catalog-selection`、`e2e:catalog-floor-race`、`e2e:single-space`、`e2e:product-scheme`、`e2e:scheme-render-entries`、`e2e:workflows` 与 `MOCK_API=1 e2e:smoke` 通过；浏览器断言全部拦截 API，未做真实后端联调。

2026-12-04 [CAT-016 管理员统一商品库](tasks/CAT-016-local-overlap-and-quotation.md#系统管理员的统一商品库) 顶部产品库合并管理员可读的各工作区本地商品和公共目录，按 RSDP 确认关系在分页前排除同款公共版。前端构建、模拟 UI 和目录专项 60 项通过。Java 全量有一项可在基线复现的收藏模糊搜索断言失败。

2026-12-04 [INTEG-003 系统管理员商品管理](tasks/INTEG-003-office-product-review.md#office-系统管理员查看本地商品) Office 管理员可按工作区只读查看本地商品、规格、图片及 Excel 批次的 RSDP 投递回执。前端构建、模拟 UI 回归、Java 全量和隔离 PostgreSQL 权限专项通过。

2026-12-04 [CAT-005 商品图片展示](tasks/CAT-005-product-image-gallery.md) 商品详情的悬停放大框从 210px 扩为最大 300px，随视口缩放并保留边缘留白。前端构建、预览几何测试与模拟 API 浏览器回归通过。

2026-12-04 [HOME-001 首页文案与封面统一编辑](tasks/HOME-001-office-homepage.md#首页文案与封面统一编辑) 已实现。首屏封面和对应文案同屏编辑，换图可预览，联合保存校验两个版本。前端构建、模拟 UI 回归、Java 全量及隔离 PostgreSQL 专项通过，真实管理员会话验证联合保存和恢复默认。生产未发布。

2026-12-04 [HOME-001 案例和图片统一编辑](tasks/HOME-001-office-homepage.md#案例和图片统一编辑) 已实现。管理员按缩略图选择案例，在一处编辑和保存图文与色板，可新增和确认删除，图库与风格区同步更新。前端构建、模拟 UI 回归、Java 全量与隔离 PostgreSQL 专项通过，隔离环境真实登录验证旧资料读取、案例增删和权限拦截。生产未发布。

2026-12-04 [HOME-001 登录后办公空间展厅](tasks/HOME-001-office-homepage.md) 已实现。默认登录进入展厅，15 个案例滚动渐显，工作台与新建项目复用既有流程。系统管理员编辑文案、风格与图片并保存至 PostgreSQL。构建、工作流及模拟冒烟、Java 全量和新增数据库专项通过，隔离环境验证真实登录、跨角色读取和非管理员写入拒绝。生产环境未发布。

2026-12-04 [空间设计缩放边界](tasks/GEOM-007-free-contour-transform.md#2026-12-04-空间设计缩放边界) 滚轮、滑条和加减按钮统一遵守适屏倍率的 10%–500%，滚轮保留鼠标位置作为缩放锚点。前端构建和 Chrome 模拟 API 冒烟通过。本机已使用最新产物重启：3001/8082 PID 74706/74705，画布与静态资源 HTTP 200、后端健康 UP，原后端日志持续追加。

2026-12-04 [RENDER-018 共用白模与生图参考](tasks/RENDER-018-shared-three-reference.md) 交互白模与 MiniMax 固定机位参考共用 Three.js 几何，Java 保留布局版本校验和简化备份。客厅快照完成浏览器导出和 Java 投影校验。Java 628 项通过、49 项跳过，前端构建、白模与家具单测、三组模拟 UI 回归通过。本机已更新。

2026-12-04 [RENDER-017 实例级效果图场景](tasks/RENDER-017-instance-scene.md) 修复未选款椅子继承同排商品，MiniMax 常规任务使用固定机位的立体场景和带编号的平面实例图，商品板按实例绑定。客厅快照重放、Java 626 项、前端构建和生图模拟 UI 回归通过，本机已更新。真实成图对照待执行。

2026-12-04 [RENDER-016 效果图完整房间结构参考](tasks/RENDER-016-complete-room-guide.md) 修正两侧墙截断及门窗悬空。按保存轮廓画完整墙面，近侧透视家具，门窗留在标注墙段。已重绘客厅快照核对两扇窗和一个门洞，Java 625 项通过、49 项跳过，本机后端已更新。外部生图画面待核对。

2026-12-04 [效果图自动选择风格与机位](tasks/RENDER-015-minimax-h3-image.md#自动选择风格与机位) 移除效果图风格与视角设置，模型按现有布局和商品参考自行选择构图。Java 623 项通过、49 项跳过，前端构建和四组模拟 UI 回归通过。真实 MiniMax 合成房间出图成功，本机前后端已更新。

2026-12-04 [效果图模型选择](tasks/RENDER-015-minimax-h3-image.md#空间效果图模型选择) 单空间和正式效果图弹窗可切换 Qwen 与 MiniMax，任务按实际所选模型提交，旧记录保留实际模型。Java 621 项通过、49 项跳过，前端构建和效果图专项模拟验证通过。本机 3001/8082 已更新，默认 MiniMax H3。

2026-12-04 [RENDER-015 MiniMax H3 空间效果图](tasks/RENDER-015-minimax-h3-image.md) 接入 H3 多参考图，沿用现有效果图入口与快照。临时 PostgreSQL 和真实 MiniMax 验证任务去重、后台生成和 PNG 保存。Java 619 项通过、49 跳过，前端构建及两项效果图模拟回归通过。本机 3001/8082 已更新，真实办公方案的画面还原待验收。

2026-12-04 [图层位置调整本机更新](tasks/LAYOUT-012-layout-dimensions.md#2026-12-04-图层位置调整本机运行更新)：沿用本轮成功构建产物更新 3001/8082，PID 79273/79272；画布与 11 项新版资源 HTTP 200，健康检查 UP。新后端日志保存在 `output/local-runtime/layer-menu-20261204.nHDgTv5U/backend.log`，旧日志保留，日志窗由用户接入；既有代码与其他监听进程保留。

2026-12-03 [空间核对新版本机更新](tasks/GEOM-003-space-review-workbench.md#2026-12-03-空间核对新版本机运行更新)：当前工作区重建并重启 3001/8082，PID 91274/91272；画布及 11 项新版静态资源 HTTP 200，健康检查 UP。原日志持续追加、无活跃 Excel 预览或导入请求；保留未提交代码及其他服务。Orca 界面访问仍未获授权，右侧日志终端跟随未完成。

2026-12-03 [CAT-022 提示词独立资源](tasks/CAT-022-material-evidence.md#提示词与业务逻辑分离) 将材质识别提示词原文迁至 `prompts/products/workbook-material-recognition.txt`，通用 UTF-8 资源加载，业务服务保留请求与校验逻辑。31 项 Java 专项及打包通过，资源与提取前内容及 JAR 内文件逐字节一致。仅结构重构，本机进程未重启，当前内存预览保留。

2026-12-03 [本机运行交接](tasks/LAYOUT-012-layout-dimensions.md#2026-12-03-本机重建与运行交接)：当前工作区前后端重建并重启，3001 `/canvas` HTTP 200、8082 健康检查 HTTP 200/UP；新 Java 追加原日志、历史保留。重启前无活跃 Excel 预览缓存或工作簿请求，浏览器保持原样。右侧日志终端因界面访问未获授权，跟随显示未完成核验。

2026-12-03 [CAT-022 原表未注明时进入 AI 图片链路](tasks/CAT-022-material-evidence.md#原表未注明时自动进入-ai-图片识别) 原表无材质（含未标注/待补充等占位）自动走当前规格看图；说明没提材料或文字步骤失败也继续图片 AI。有证据、高置信度且组成大类完整的结果自动填入并进入可导入，不再因纯视觉一律待核对；未知/部分/低置信度继续待核对。31 项 Java 专项、打包、前端构建与工作流模拟回归通过，本机前后端已更新，使用新版需重新选择 Excel。

2026-12-03 [CAT-022 材质原表优先与规格证据核对](tasks/CAT-022-material-evidence.md) 已更新本机前后端。原表列/规格说明优先，等价名称归一，按原表行绑定图片；多规格无绑定不借首图。说明初步提取仍核对完整组成，部分/低置信度/图片推测留待核对。构建、28 项 Java 专项、主工作流模拟回归及真实 Qwen 文字小样通过；MDF+钢板正确归一，颜色/吸塑工艺不猜基材。新版需重新选择 Excel，旧预览缓存随后端重启释放，未代用户保存商品。真实工作簿全量准确率未验收。

2026-12-03 [CAT-021 缺材质进入待核对](tasks/CAT-021-category-material-review.md#缺材质进入待核对) 供应商预览将任一规格缺材质的商品归入待核对，排除出可导入；选中缺材质商品时不能确认导入。补齐后计数更新，手工输入保持详情，离开字段后切换下一件。构建与主工作流模拟回归通过，本机 3001 已更新，原草稿页保留，未执行真实商品保存。

2026-12-03 [CAT-021 材质自动填入](tasks/CAT-021-category-material-review.md#材质自动填入) 按最新要求移除 AI 建议筛选和所有采用/一键补充入口，品类确定后后台识别成功直接填入空白材质。已有/手工内容与迟到结果保护保留，未知/失败仍待补充并支持重试；图片估计保留来源提示。构建、主工作流模拟回归及桌面/390 px 检查通过，本机 3001 已更新，原草稿页保留，未执行真实商品导入。

2026-12-03 [CAT-021 商品列表 AI 建议筛选](tasks/CAT-021-category-material-review.md#商品列表-ai-建议筛选) 删除独立「资料统一核对」区域与表格，在「待核对」旁新增「AI 建议」筛选，按待采用建议的商品数计数。字段灰字与采用按钮保留，一键补充、重试和进度移至商品列表；采用后数量更新并切换下一件。前端构建、主工作流模拟回归及桌面/390 px 截图检查通过，本机 3001 已更新，原有未导入草稿页保留。

2026-12-03 [CAT-021 材质核对清单精简](tasks/CAT-021-category-material-review.md#材质清单显示精简) 去掉「依据与结果」整列、长段说明及底部长提示，清单只保留勾选、商品/型号、品类/规格和材质建议。单规格也移除 AI 依据展开内容，识别和采用规则不变。前端构建、主工作流模拟回归和截图检查通过，本机已更新，原有未导入草稿页保留。

2026-12-03 [CAT-021 材质灰字建议与采用](tasks/CAT-021-category-material-review.md#字段内灰字建议与采用) 移除单件 AI 识别/核对按钮，建议改为材质输入框内浅灰占位文字，旁边直接采用，采用前实际材质仍为空；图片估计提示保留，详细依据折叠显示。构建、主工作流模拟回归及桌面/390 px 视觉检查通过。本机前端已更新，原有未导入草稿页保留；本轮未重复调用真实模型或修改商品。

2026-12-03 [CAT-021 一键补充材质入口](tasks/CAT-021-category-material-review.md#一键补充入口) 资料统一核对区保留可选「一键补充材质」，一次填入仍为空且上下文有效的勾选建议，不重复识别、不提交保存，最终统一确认导入仍保留。构建与主工作流模拟回归通过，新增 7 项批量填入及调用/保存次数不变断言。本机已更新，真实格致 11 项建议生成后按钮可用，未代用户填入或导入。

2026-12-03 [CAT-021 品类优先与后台材质核对](tasks/CAT-021-category-material-review.md) 已更新本机前端。先确定品类，缺失材质自动后台识别，期间可继续编辑，最后一次「确认资料并导入」统一采用勾选建议并保存。构建、主工作流模拟回归通过，覆盖请求顺序、异步编辑与迟到结果保护、失败重试及 12 件商品统一保存。真实格致文件识别 42 件品类后自动处理 11 个缺材质规格，全部返回建议；原未导入标签页保留，新版另开标签页供统一核对。真实保存、测试站和生产部署未执行。

2026-12-03 [CAT-020 缺材质批量识别与统一采用](tasks/CAT-020-batch-material-review.md) 已更新本机前端。整份文件一键识别缺材质商品，支持进度、部分失败重试、集中清单及统一采用，保留已有/手工材质。构建、主工作流模拟回归通过；12 件模拟商品覆盖跨分页搜索、未知/失败重试和取消部分建议。真实格致文件 11 件缺材质商品全部生成建议，集中待用户统一采用，未提交商品保存。测试站和生产未部署。后续流程由 CAT-021 改为自动后台识别和一次确认导入。

2026-12-03 [CAT-019 材质待补充与当前商品 AI 建议](tasks/CAT-019-import-material-suggestions.md) 已更新本机 3001/8082。缺材质不再显示资料齐全；材质数量提示、建议和错误按商品隔离。新增当前商品图片识别入口，图片估计限制为材质大类，人工采用后才填入字段。前端构建、23 项 Java 专项和主工作流模拟回归通过。真实格致 `12FWS202` 图片调用 Qwen 返回「板材、金属」，页面保留待补充状态、估计提醒和待采用建议，未写入商品。测试站和生产未部署。

2026-12-03 [CAT-018 本机真实文件复核](tasks/CAT-018-import-existing-models.md#2026-12-03-本机旧标签页复核) 本机 3001/8082 的 10:37 运行版本已含批量跳过修复，用户旧标签页仍使用刷新前的组件。已刷新原标签页并重新读取真实宋韵 Excel，页面显示 10 件已有型号全部跳过，无需重复导入；工作区仍为 56 件，未执行新增或覆盖保存。真实混合新旧商品写入和测试站部署待验收。

2026-12-03 [CAT-018 商品导入批量跳过已有型号](tasks/CAT-018-import-existing-models.md) 已实现。模板与供应商原表集中排除已有型号并显示数量及清单，新商品继续导入，已有商品不占新增名额；服务端在工作区事务锁内再次核对，保留原商品资料并支持批次重试。前端构建、工作流和模拟冒烟通过；商品专项 22 项通过（含隔离 PostgreSQL 8 项）。隔离数据库全量 Java 651 项，1 项已有收藏搜索断言失败、7 项跳过；未修改基线已复现该失败。首次交付时未部署，后续本机验证见上条。

2026-12-04 [LAYOUT-012 图层按钮移至适屏右侧](tasks/LAYOUT-012-layout-dimensions.md#2026-12-04-图层按钮移至适屏右侧) 产品选型的「图层」紧邻「适屏」右侧，前端构建和建筑标注模拟回归通过。

2026-12-03 [GEOM-003 工具提示与图层菜单](tasks/GEOM-003-space-review-workbench.md#2026-12-03-工具提示与图层菜单) 工具栏说明和快捷键按悬停或键盘焦点显示。空间核对与产品选型共用「图层」菜单，空间核对保留实际尺寸标注开关。前端构建、空间核对、建筑标注、产品选型与模拟冒烟通过。

2026-12-03 [LAYOUT-012 选择按钮悬停提示](tasks/LAYOUT-012-layout-dimensions.md#2026-12-03-选择按钮悬停提示) 移除独立信息按钮，操作说明跟随「选择」按钮的悬停和键盘焦点。前端构建、模块推荐和产品选型模拟回归通过。

2026-12-03 [RECOMMEND-006 应用选品就地置灰与推荐列表保留](tasks/RECOMMEND-006-apply-in-place-applied-state.md) 款式推荐应用成功后按钮就地变为灰色禁用「已应用」，不再自动重新匹配；候选、筛选、排序与滚动位置保留，仅同步推荐结果修订号。「已应用」按真实绑定关系（productId + 购物车行）计算，同步同规格需作用范围全部绑定；替换商品后状态随之前往新商品。前端构建与推荐 UI 回归通过，无后端改动。

2026-12-07 [LAYOUT-051 通道复制与连续放置](tasks/LAYOUT-051-channel-copy-placement.md) 通道列表与属性卡支持「复制并放置」，Ctrl/Cmd+左键点击画布条带同样复制并放置，Ctrl/Cmd+V 可从设置面板或其他工具启动；Esc、右键或顶部按钮取消且保留已放置通道。列表默认折叠且单条展开，底部保留「再次粘贴」。复制规则字段、独立 ID、边界与重合检查、撤销保存沿用现有通道契约。合并时修复 macOS Ctrl+左键触发退出和小数毫米边界查重。前端构建、通道几何测试及模拟 UI 通过；真实后端联调未执行。

2026-12-03 [CAT-013 产品选型底部操作区收纳](tasks/CAT-013-catalog-selection-tray.md#2026-12-03-产品选型底部操作区收纳) 删除商品栏下方独立提示/操作行及左侧文字，复制选品、粘贴选品和单件选品入口移至“去选品”下方，原业务逻辑不变。右侧操作区预留固定高度，避免入口出现导致画布缩放并把单击误判为拖动。前端构建与 `e2e:catalog-selection` 模拟回归通过，覆盖按钮边界、高度稳定和单件选品点击；真实登录后的业务联调未执行。

2026-12-03 [LAYOUT-012 图层与对照移至工具栏](tasks/LAYOUT-012-layout-dimensions.md#2026-12-03-图层与对照移至工具栏) 右上角浮框改为顶部「图层」菜单，四项图层控制按需展开。前端构建、建筑标注、产品选型和楼层参考图模拟回归通过。排版规划中图层相关断言通过，后续仍停在既有撤销选品断言。

2026-12-03 [LAYOUT-012 外接长宽分边标注](tasks/LAYOUT-012-layout-dimensions.md#2026-12-03-外接长宽分边标注) 将选择说明收进工具栏信息按钮，操作反馈按需显示在工具栏下方，闲置时不预留空白行。外接长宽沿轮廓两侧分别标注。前端构建、模块推荐、家具多选、产品选型、工作流和模拟冒烟通过，未执行真实后端联调。

2026-12-03 [FLOW-008 产品选型空间信息精简](tasks/FLOW-008-product-scheme-routing.md#2026-12-03-产品选型空间信息精简) 当前房名集中到顶部标题，移除画布用途下拉和右栏重复摘要。尺寸由画布开关控制，空间核对继续维护用途分类。前端构建、模块推荐和产品选型专项、工作流、模拟冒烟通过，未执行真实服务联调。

2026-12-03 [CAT-013 PR #54 公共库切换刷新选品价格](tasks/CAT-013-catalog-selection-tray.md#2026-12-03-pr-54-公共库切换刷新选品价格) 公共库切换成功后立即清除旧选品目录并按新权限读取，迟到目录响应作废。同页关闭、重开验证了价格回落和恢复，已选状态保留。前端构建、选品栏、选品切层、产品选型、效果图入口、账号中心、工作流和模拟冒烟通过，真实商品源未联调。

2026-12-02 [FLOW-008 产品选型工作区布局](tasks/FLOW-008-product-scheme-routing.md#2026-12-02-产品选型工作区-grid-布局) / [CAT-013 底部槽位价格展示](tasks/CAT-013-catalog-selection-tray.md#2026-12-02-底部槽位价格展示修复)：分支提交 `003d1da` 将产品选型主体改为 grid，侧栏贯穿全高，预览 footer 与画布等宽，排版操作改为双列；同一 PR 修复槽位价格行只显示价格/待报价，并按家具顺序优先取当前商品缓存、缓存缺失时回退选品快照。补齐桌面几何、双列按钮、600px 滚动后生成记录可达、价格冲突/缺价/回退/零价及编码不重复断言。前端构建、产品选型/选品/模块推荐/效果图入口/单空间专项、`e2e:workflows` 与 `MOCK_API=1 pnpm e2e:smoke` 通过；浏览器用例均拦截 API。真实后端价格、真实生图和全宽度人工视觉验收未执行；无 Java/CAD 改动，未运行对应测试。

2026-12-01 [FLOW-007 收藏与组合定向应用](tasks/FLOW-007-product-scheme.md#2026-12-01-收藏与组合定向应用已实现真实联调受主项目服务阻塞) 已实现项目/个人收藏单件、组合及组合明细定向应用，新增组合只读分配预览并处理目标/版本竞态；整夹入口和收藏专用批量逻辑已移除，不改数据库。Java 全量 595 项 0 失败，前端构建及六项模拟 UI 通过。真实页面确认框与规格选择正常，但主项目 RSDP 后端不可用导致公共规格校验失败，未写入商品；真实业务验收未通过、未部署。

2026-12-02 [FLOW-004 边界重叠升级为阻断 + 1% 容差](tasks/FLOW-004-review-gate-and-batch-confirm.md) 跨空间面积重叠从提示升级为复核签发阻断项，并引入相对容差规避贴得紧的相邻空间被误伤：重叠面积 ≤ max(0.01 mm², 较小空间面积 × 1%) 视为可接受接触，不阻断复核签发与进入排版；超过才列入 failed 并附"与「X」边界重叠，请复核"原因。前端 `zoneLayoutProblem` 接受 zones 参数，新增 `crossZoneOverlapBeyondTolerance` 与 `CROSS_ZONE_OVERLAP_TOLERANCE_*` 常量；`layoutBlocker`、`SpaceReview.status` / `canConfirmReview` 与项目清单页 `confirmZone` 共用同一套规则。后端新增 `OfficeCanvasReviewPolicy.requireZoneNoOverlapWithOthers`（基于 `java.awt.geom.Area` 交集面积与较小空间面积 × 1% 阈值比对），在单个/一键复核签发前调用。共用边/接触等零面积交集保持合法相邻，凹形缺口内放另一空间仍允许。项目清单页 confirmSpace 失败 toast 显示具体阻断原因，并提供"前往空间设计处理 →"按钮跳转 `/canvas?floorId=…&zoneId=…`。e2e-space-review 重叠场景断言反转：编辑产生重叠后徽标变「需修正」、`advance` `aria-disabled=true`，撤销后恢复；手画空间场景末尾清理多余空间只留一个让窗标注测试可在无重叠画布运行；文件末尾"总览列表改名"和"画布名称标签快捷编辑属性"两段因手画空间相互重叠与新规则不兼容已临时下线。后端新增 5 项用例：单个复核拒发重叠、一键复核把重叠列入 failed、相邻共用边通过、10mm×3000mm（0.25%）容差内通过、100mm×3000mm（2.5%）超容差拒绝。Java 全量 583 项、0 失败、28 跳过；前端构建、空间核对 UI mock、MOCK 冒烟、workflows 通过；真实数据库链路、多用户并发与真实识别图纸验收未执行。

2026-12-02 [QUOTE-001 PR #37 合并修复](tasks/QUOTE-001-project-quotation.md#2026-12-02-pr-37-合并修复) 草稿核对使用当前方案，已失效或换版需重新试算。恢复独立下载草稿，确认后按报价 ID 下载。毛利率计价到角，现有画布尺寸弹窗提示越界处理方式。前端构建和模拟 UI 回归通过。隔离 PostgreSQL 验证来源回读与事务锁。真实工作区报价验收待执行。

2026-12-02 [FLOW-008 项目清单空间入口补漏](tasks/FLOW-008-product-scheme-routing.md) 项目清单左侧空间和排版入口统一使用 `productSchemeRoute()`，避免遗漏 `view=products` 进入普通设计画布；新增清单左侧空间点击及普通设计画布升级断言。前端构建、路由单测、项目楼层、产品选型和工作流模拟回归通过，未执行真实后端集成。

2026-12-02 [CAT-017 PR #44 合并与扩展部署](tasks/CAT-017-office-local-keyword-search.md#2026-12-02-pr-44-合并与扩展部署) 本机 `office` 和测试站 `office_test` 已安装 `public.pg_trgm` 1.6，规范化函数及两个 GIN 索引核验通过，两端安装前备份已验证。本机 Java 已更新并使用真实工作区商品验证全角型号搜索、联想词与管理列表。Java 全量 612 项（0 失败、41 跳过），主分支和 test 候选构建与四项模拟 UI 回归通过；测试站应用随 test 分支 Jenkins 发布，正式环境未发布。

2026-12-02 [CAT-017 评审修复](tasks/CAT-017-office-local-keyword-search.md#2026-12-02-评审修复联想词生命周期ime-与管理页一致性) 输入变化和失焦会作废旧联想结果及待处理响应，避免立即回车采用旧词和迟到响应重开下拉；两个搜索框跳过 IME 组字回车。本地管理翻页、重试和空结果提示统一读取已提交关键词；管理列表与联想词共用名称、型号和编码的规范化容错召回，保持更新时间排序。隔离 PostgreSQL 专项 14 项通过；Java 全量 578 项、0 失败、0 错误、28 跳过；前端构建、工作流、商品筛选、选品及模拟冒烟通过。IME 为合成事件验证，真实业务目录、操作系统输入法、生产部署与统一 CI 未验收。

2026-12-01 [CAT-017 搜索只在显式提交时刷新](tasks/CAT-017-office-local-keyword-search.md#2026-12-01-搜索只在显式提交时刷新) 商品库和本地商品管理去掉输入 180ms 防抖，关键词只在回车或「搜索」按钮时提交，输入过程只拉联想词；新增逐字输入不发列表/筛选请求的回归断言，`e2e:product-filters` 与 `e2e:workflows` 本次重跑通过。

2026-12-01 [CAT-017 联想词选中关闭](tasks/CAT-017-office-local-keyword-search.md#联想词选中关闭) 商品库和本地商品管理点选联想词后立即关闭下拉，不再被输入监听重新展开；修复前新增断言可复现，修复后前端构建、工作流和商品筛选 mock 回归通过。

2026-12-01 [CAT-017 联想词点击穿透修复](tasks/CAT-017-office-local-keyword-search.md#2026-12-01-联想词点击穿透修复) 联想项改为 click 选择、mousedown 仅阻止失焦，避免下拉关闭后点击穿透到下方商品卡；`e2e-workflows` 使用真实坐标点击验证仍停留在商品库。前端构建与工作流回归通过。

2026-12-01 [CAT-013 分类筛选保持](tasks/CAT-013-catalog-selection-tray.md#2026-12-01-分类筛选保持) 商品库选品分类筛选与 URL 同步，清空后进入详情再返回不再恢复旧品类，点击槽位仍按位置品类筛选并清空旧关键词。`e2e-catalog-selection` 新增清空分类→详情→返回的回归。前端构建与选品、工作流、商品筛选模拟回归通过。

2026-12-01 [CAT-017 本地商品普通关键词搜索](tasks/CAT-017-office-local-keyword-search.md) 已实现。普通商品库的本地关键词改为 NFKC 规范化、精确/前缀/连续包含/trigram 分层召回，编码与型号优先，名称与型号支持错字容错；trigram 阈值按词长分级（2-3 字 0.3、4-6 字 0.1、7 字以上 0.3），4 字两处错字可召回。新增本地商品联想词接口和下拉选择，包含输入的首条联想词默认高亮、回车优先采用；`/products` 与 `/products/local` 搜索框改为回车或「搜索」按钮触发；公共 RSDP 搜索仍使用原始关键词，管理列表匹配规则与智能搜款入口不变。新增幂等迁移与 GIN 表达式索引，扩展对象显式固定在 public。合并上游 main 后 Java 定向 52 项、全量 577 项（0 失败、0 错误、7 项无关跳过），真实 PostgreSQL 专项 13 项实际执行；前端构建与商品筛选、工作流 mock 回归通过。真实业务目录验收、生产部署与统一 CI 未执行。

2026-12-02 [LAYOUT-047 PR #45 合并修复](tasks/LAYOUT-047-meeting-furniture-reference.md#2026-12-02-pr-45-合并修复) 单件弹窗恢复二维原位换图例和单件尺寸校验，窄屏分行显示。前端构建、主桌判定及七项模拟 UI 回归通过。布局规划、预览拖动、自定义模块保留基线已知失败记录。

2026-12-02 [LAYOUT-047 主会议桌单件与组合编辑入口](tasks/LAYOUT-047-meeting-furniture-reference.md#2026-12-02-主会议桌单件与组合编辑入口) 主会议桌右键默认打开单件尺寸弹窗，显式进入组合重算；已绑定商品弹窗按视口限宽并钳制双向位置，390×844 操作可达。前端构建、主桌判定、家具多选、单空间和工作流模拟回归通过；组合布局专项的新入口及撤销断言通过，但全脚本停在后续购物车撤销恢复断言，未记为全量通过。

2026-12-02 [QUOTE-001 快照导出与系数精度统一](tasks/QUOTE-001-project-quotation.md#2026-12-02-快照导出与系数精度统一) 「确认并下载 Excel」改为按确认返回的 quotationId 走新增的 `GET /quotation/{quotationId}/export` 导出已保存快照，不再 POST 草稿实时重算，商品调价或下架后仍可下载；系数/毛利率在 `QuotationPricing` 统一按 numeric(12,4) 四位小数规范化，试算、落库、匹配同口径，1.23456 落库回读后重复确认仍返回原报价 ID 与版本号；展示价用例期望值修正为 1600.00（1280 × 1.25）。JDK21 下 Java 全量 621 项通过、27 项环境门控跳过（含新增精度回归），前端构建、报价与主工作流模拟回归（本机 Chrome）通过；真实 Office 数据库回读及业务链路验收未执行。

2026-12-01 [QUOTE-001 报价确认并下载](tasks/QUOTE-001-project-quotation.md#2026-12-01-确认并下载-excel) 报价预览移除顶部独立下载，底部新增「确认并下载 Excel」；确认成功后才导出，共用冻结载荷，已确认时按钮显示「下载 Excel」且仅下载，导出失败可仅重试下载。前端构建、报价与主工作流模拟回归通过，桌面和 390px 截图已核对；真实 Office 业务链路未验收。

2026-12-01 [QUOTE-001 展示价重复确认响应修复](tasks/QUOTE-001-project-quotation.md#2026-12-01-展示价重复确认响应修复) 首次与重复确认已共用响应组装和字段清理，Office 展示价模式下均隐藏计价参数及行级出厂价，数据库审计快照不变。组合回归验证重复确认沿用原报价 ID、第 1 版和创建时间，不重复写入主表、明细或审计；新增用例在旧实现复现字段泄露，修复后报价服务 36 项、Java 全量 584 项通过，14 项环境门控跳过。未执行真实 Office 数据库及业务链路验收。

2026-12-01 [QUOTE-001 Plan 来源匹配修复](tasks/QUOTE-001-project-quotation.md#2026-12-01-plan-来源参与确认草稿匹配) 报价预览核对已纳入报价行楼层的方案确认 ID。同一区域 Plan A/B 即使商品、数量和金额完全一致，来源不同也会返回未匹配并恢复确认按钮；同来源同内容仍禁止重复确认，无报价行楼层不干扰结果。新增回归在旧实现 3 项中 2 项失败，修复后 Java 全量 583 项通过、14 项环境门控跳过，前端构建、报价与主工作流模拟回归通过；真实 Office 数据库及 Plan A/B 业务链路未验收。
2026-12-02 [PROJECT-005 楼层参考图弹层优化](tasks/PROJECT-005-floor-reference-images.md#2026-12-02-单列高度联动与悬停预览) 参考图改为单列，最大高度随实际画布与视口同步，10 图内部滚动；悬停复用商品大图预览，保留新窗口打开原图。补齐项目树及核对/设计空间树的单列、长文本和末尾图片可达回归，修正需求开关测试的动画等待。前端构建、五项模拟 UI 专项与模拟冒烟通过；JDK 21 Java 全量 594 项，0 失败、0 错误、27 个数据库门控跳过。真实后端、PostgreSQL 与业务验收未执行。

2026-12-01 [FLOW-006 项目清单数量输入](tasks/FLOW-006-server-proposal-cart-validation.md#2026-12-01-项目清单数量输入) 商品详情支持输入数量并保存，归零移除对应清单行。前端构建、清单专项、工作流与模拟冒烟通过。真实项目写入待验证。

2026-12-01 [GEOM-018 PR #41 合并修复](tasks/GEOM-018-spatial-facilities.md#2026-12-01-pr-41-合并修复) 踢脚线支持沿墙拖绘，电源与弱电支持矩形缩放，空间核对与产品选型共用缩放控件。首次加载旧画布或切换 Plan B 时，点位格式转换保留排版确认和现有修订。前端构建、三项前端单测、六项浏览器模拟回归及 Java 专项 47 项通过。

2026-12-01 [DEV-001 已有宋韵商品对应与参考价](tasks/DEV-001-test-product-sync.md#已有宋韵商品对应与参考价) 保留本机商品、规格和图片 ID，建立 10 个宋韵对应关系并完成实际同步。按原报价册补齐测试站宋韵 11 条规格和本机意境 37 条规格的参考价。已登录两端核对显示，Java 同步及工作簿专项 38 项通过，含实际 PostgreSQL 10 项。

2026-12-01 [WORKSPACE-007 PR #33 合并修复](tasks/WORKSPACE-007-floor-delete.md#2026-12-01-pr-33-合并修复) 删除与识别写入通过楼层行锁协调，IndexedDB 沿用 v2，按键范围清理旧缓存。Java 全量及隔离 PostgreSQL、前端构建和六项模拟 UI 通过。图纸交接专项在基线与修复版均等待标题超时。

2026-12-01 [DEV-001 Java 商品同步](tasks/DEV-001-test-product-sync.md) 已完成并在本机启用。Java 通过鉴权接口单向拉取商品、规格、图片和参考价，具备版本/冲突保护与持久化重试；此前 Python 文件与 LaunchAgent 已移除。全量 581 项，0 失败、23 跳过；14 项同步 HTTP/权限/调度测试及显式 PostgreSQL 9 项通过。真实测试站新增/修改约 17–20 秒自动同步，临时样品已清理；原有 19 张商品/项目/排版等业务表摘要不变。源测试站无需发布新应用。

2026-12-01 Office 公共商品详情选定规格后，页首和「商品规格」同步显示该规格销售价。旧规格缺价时沿用主档销售价。重启本地后端后，已用经销商会话核对「迈克」三个规格的售价。待发布。

2026-12-01 [CAT-016 公共规格售价与经销商报价](tasks/CAT-016-local-overlap-and-quotation.md) Office 详情和预算优先读 RSDP 独立规格售价，经销商按该售价乘报价系数，默认 1。已确认报价按快照回读。Java 560 项、0 失败、14 跳过，前端构建、报价与报价快照的浏览器模拟通过。待部署与真实工作区联调。

2026-12-01 [同步 origin/main（5160162）](tasks/WORKSPACE-007-floor-delete.md) 合并主分支最新 14 个提交：公共商品按工作区权限读取销售价、导入自动区分供应商参考价与出厂价、画布窄屏房间类型与家具控件修复，以及 PR #42/#38 合并。仅 `docs/status.md` 顶部日志冲突，按日期保留双方条目（本地 WORKSPACE-007 记录在前，远端 CAT-016/#38/CAT-013 记录在后）；`useOfficeApi.ts` 与 `docs/architecture.md` 自动合并后人工核对无残留 `status` 参数或 `catalogSource` 引用。验证：前端 `pnpm build` 通过；`mvn -f backend/pom.xml test`（JDK 21，配置 `RSDP_TEST_POSTGRES_URL`/`RSDP_TEST_DATABASE_URL`）571 项、0 失败、0 错误、0 跳过；`git diff --check` 通过。浏览器 e2e 未执行：本机 Playwright 缺少 chromium 1248（仅存 1255），在线下载无响应，属环境阻塞，不计为通过。本机 `application.yml` 环境地址改动保留在工作区未提交。

2026-12-01 [WORKSPACE-007 默认新库缺表修复](tasks/WORKSPACE-007-floor-delete.md#默认新库缺表修复2026-12-01) `SchemaInitializer` 补注册 `V20261014__spatial_scene_initial.sql` 与 `V20261015__space_template.sql`，修复新库及缺表存量库删除空楼层时连续触达 `floor_plan_design_scene`、`floor_plan_document`、`office_space_template` 缺表的问题。新增真实空白 PostgreSQL schema 初始化、重复初始化保留数据及新旧空间表场景下经真实 `DELETE` 控制器路由删除的回归，均断言只剩一层；专项 3 项与 Java 全量 560 项均实际执行，0 失败、0 错误、0 跳过。未做真实页面业务验收。

2026-11-30 [WORKSPACE-007 IndexedDB 清理重构](tasks/WORKSPACE-007-floor-delete.md) 图纸原图 IndexedDB 访问收敛到共享模块 `utils/floorFileStorage.ts`（库名/版本/建表/索引唯一入口），消除 `ProjectDrawingRecognition.vue` 与 `floorClientData.ts` 的重复打开逻辑。库版本 2→3 新增 `floorId` 索引，楼层删除清理由全库 `getAll()` 改为索引游标删除（只读该楼层记录，不再加载全部 Blob），并补匹配 `storageScope`（无 scope 旧记录仍清理）；单条删除同时清新旧两种键。前端构建通过；`e2e:project-floors`（含楼层删除用例）/`e2e:workflows`/`e2e:workspace-isolation`/模拟冒烟通过（本机 Chrome 执行）；v2→v3 升级路径经真实应用代码一次性脚本验证（旧记录保留、索引建成、其他楼层不受影响）。真实联调与业务验收待执行。

2026-11-30 [WORKSPACE-007 前端列表竞态修复](tasks/WORKSPACE-007-floor-delete.md#前端列表竞态修复2026-11-30) 修复 `refreshProjects` 与楼层删除的竞态：在途重取的旧快照响应晚到会让已删楼层"复活"，删除也可能改动已被替换的旧 project 对象。store 新增 `projectListVersion` 计数（本地增删改后递增，过期响应整体丢弃，与 statusOverrides 的字段级保护互补），`deleteFloor` 改为 await 后重新 find 再更新。前端构建通过；`e2e:project-floors` 新增延迟旧快照回归通过并经反向验证（未修复代码下如期失败）；`e2e:workflows`/`e2e:project-status`/`e2e:project-refresh` 通过（mock 拦截，本机 Chrome 执行）。真实联调与业务验收待执行。

2026-11-30 [WORKSPACE-007 楼层删除并发修复](tasks/WORKSPACE-007-floor-delete.md#末层保护并发修复2026-11-30) 修复末层保护 TOCTOU 漏洞：原实现计数在锁外且锁 key 为楼层 ID，同项目并发删除两个不同楼层可双双通过校验删成零层。改为 `OfficeWorkspaceLockMapper.lockProject`（项目级 advisory lock，独立 seed）串行化同项目删除，楼层归属与末层计数移入锁内核验，锁顺序固定项目锁 → 楼层锁。Java 全量 527 项、0 失败、0 跳过（PostgreSQL 门控测试本次实际执行）；新增真实库双连接并发测试通过，并经反向验证（移除项目锁后测试如期失败）。真实业务验收待执行。

2026-11-28 [WORKSPACE-007 楼层删除](tasks/WORKSPACE-007-floor-delete.md) 项目设置对话框楼层列表新增删除按钮与不可恢复确认弹窗；确认后经 `DELETE /api/v1/office/projects/{projectId}/floors/{floorId}` 在单事务内清理识别批次、遗留空间链路、画布、购物车、房间方案、方案确认（先 retired 再硬删）、效果图、空间模板与楼层行，历史报价单作为快照保留。业务规则：项目至少保留一个楼层（后端拒绝+前端禁用）、报价不阻止删除。删除激活楼层时前端重置画布并切换到剩余楼层，同步清理 localStorage 草稿与 IndexedDB 图纸缓存。Java 全量 523 项、0 失败（PostgreSQL 门控测试因未配置环境变量跳过，不计数据库验收）；前端构建、项目楼层（含删除用例）/工作流模拟 UI 与模拟冒烟通过。真实联调与业务验收待执行。

2026-12-01 [CAT-016 同款覆盖与商品来源报价](tasks/CAT-016-local-overlap-and-quotation.md) 已修正公共商品取价。Office 使用审核确认的 ID 覆盖整件公共同款，并按本地规格参考价报价。开放目录权限后，可见的非重叠商品直接显示 RSDP 销售价。RSDP 审核新建主档时可独立定价。两端 Java 回归和前端构建通过，Office 商品库、推荐和报价模拟回归通过。部署与真实工作区双服务验收待执行。

2026-12-01 [PR #38 商品库合并修复](tasks/CAT-013-catalog-display-simplification.md#2026-12-01-pr-38-合并修复) Office 本地商品确认入库即上架。普通分页与筛选均按在售公共商品计数，普通成员的详情响应裁去商品、规格及图片记录时间。Java 全量 558 项、0 失败、7 跳过，隔离 PostgreSQL 验证新商品保存后立即可见。前端构建及五项模拟回归通过。

2026-12-01 [CAT-013 商品信息显示精简合并复验](tasks/CAT-013-catalog-display-simplification.md#2026-12-01-合并-upstreammain62dd2b1) 合并 `upstream/main`（`62dd2b1`）并解决 13 个内容冲突，保留本地选品、智能搜款、底部选品栏和 Office 展示价；普通列表、高级筛选及智能搜款仍固定只返回在售公共商品，卡片精简、材质回落与商品记录权限裁剪不变。Java 全量 556 项、0 失败、14 跳过，前端构建及筛选、工作流、组合、方案、选品、收藏和模拟冒烟通过；真实商品源联调与业务验收未执行。

2026-11-30 [FLOW-007 PR #32 合并修复](tasks/FLOW-007-product-scheme.md#2026-11-30-pr-32-合并修复) 手动布局两步流程已合入；组合草稿和保存队列改由共享状态持有，修复收起/展开丢最后编辑、切换来源后名称和应用按钮不同步，并恢复失效商品提示。与最新主分支整合后的前端构建及八项浏览器模拟回归通过；未做真实业务联调。

2026-11-30 [PR #35 商品库选品合并修复](tasks/CAT-013-catalog-selection-tray.md#2026-11-30-pr-35-合并后修复) 公共和本地商品详情共用选品入口。提交固定规格与目标家具，返回商品库保留选品上下文；关库后可选本地商品。前端构建、选品／切层模拟专项及 Java 模块推荐与绑定 18 项通过，未写入真实项目。

2026-12-01 [LAYOUT-013 PR #42 空间标签](tasks/LAYOUT-013-layout-panel-ux.md#2026-12-01-pr-42-空间标签与画布操作条) 房间类型与尺寸移至画布。顶部控件按可用宽度换行，修复旋转控件与窄屏下拉遮挡。前端构建和七项浏览器模拟回归通过。

2026-11-30 [CAT-013 选品粒度修复](tasks/CAT-013-catalog-selection-tray.md#2026-11-30-评审修复同组部分已选与子项选品粒度) 同组部分已选不再被当成整组已选：「去选品」落到仍有未选家具的组且只带未选子集，补选提交不覆盖已选家具；画布同组家具显示「组号-子序号」角标，单选家具可「单独选品（仅此把）」；商品详情提供「整组替换 / 仅换此把」，单件进入需显式选整组才扩大范围，提交与返回 query 保持实际应用范围。后端未改。前端构建、`e2e:catalog-selection`（含新场景）、`e2e:catalog-floor-race`、`e2e:single-space`、`e2e:workflows`、`MOCK_API=1` 冒烟与 `git diff --check` 通过；真实后端联调未执行，改动未提交。

2026-11-30 [CAT-013 评审修复](tasks/CAT-013-catalog-selection-tray.md#2026-11-30-评审修复选品响应绑定发起楼层) 选品请求与写回绑定发起时的楼层、修订号与方案 token：`recommendModule`/`selectModuleProduct` 显式传楼层与 token，草稿保存后、推荐与选品返回后各校验一次；迟到响应不再覆盖切层后的画布，也不会随切层保存写进另一楼层的保存接口。新增 `e2e:catalog-floor-race`（一层选品响应延迟 1200 ms 期间切层）并做了反向验证，`e2e:catalog-selection` 与前端构建通过。后端未改；本次修复未提交。

2026-11-30 [CAT-013 商品库底部选品栏](tasks/CAT-013-catalog-selection-tray.md) 产品选型底部家具栏改为大槽位 + 单一全局「去选品」；去选品前校验当前空间全部家具已确认排版，未确认时禁用按钮并提示；商品库仅在选品入口显示同一底部栏，单击槽位按品类筛选；商品详情右下角新增「选择该商品」，按规格推荐/批量绑定后返回商品库回填槽位。家具分类按完整路径和别名匹配商品库分类（如高管桌→班台）；匹配不到时显示全部在售并提示，不再用家具名搜索商品。直接进商品库不显示底部栏，最底部风格/操作行未改。新增 `e2e:catalog-selection` 并通过；前端构建、单空间、工作流、商品筛选、方案效果图入口与 `MOCK_API=1` 冒烟通过。真实后端联调未执行，改动未提交。

2026-11-30 [CAT-016 方案确认与历史兼容修复](tasks/CAT-016-local-overlap-and-quotation.md#方案确认与历史兼容修复) 已实现。方案确认核验当前有效规格、排版与清单。确认与效果图场景比较忽略快照价格，旧确认保留编号。正式报价仍校验当前来源价格。Office Java 536 项，0 失败、14 跳过，前端构建及报价、项目清单、效果图、工作流和冒烟模拟回归通过。真实工作区发布和联调待执行。

2026-11-30 [PERF-004 楼层先显示](tasks/PERF-004-canvas-catalog-loading.md) 将商品目录移出画布和购物车的等待链路，3D 白模复用同一份目录，清单金额展示加载或重试状态。真实同楼层冷读首屏从 1.93–2.10 秒降至隔离预览的 0.18–0.30 秒，本机 3001 更新后复测为 0.58–0.71 秒。前端构建和七项浏览器模拟回归通过。

2026-11-30 [FLOW-008 PR #31 合并修复](tasks/FLOW-008-product-scheme-routing.md#2026-11-30-合并修复) 空间核对与模板统一进入产品选型，底部提供概念预览和空房间白模。正式效果图从生成记录重试时保留当前确认 ID，失效记录保留查看，只有项目编辑成员可以生成或重试。前端构建、路由单测、效果图入口专项及主工作流和冒烟模拟回归通过。真实生图未执行。

2026-11-30 [FLOW-008 评审收尾](tasks/FLOW-008-product-scheme-routing.md#2026-11-30-评审收尾) 空间核对/顶部导航进入产品选型时保留 `analysisId` 与 `renderExperiment`，刷新后不丢图纸识别版本和效果图实验参数；模板副本只保留实验参数，不沿用旧图纸 `analysisId`。`e2e:product-scheme` 改为 mock 预置组合并移除旧商品库组合前置，入口、模板路由、概念/正式效果图与空房间 3D 白模断言已实际执行通过；删除任务文档中指向未入库 `output/temp` 的失效截图链接。前端构建、`test:product-scheme-route`、`e2e:space-review`、`e2e:product-scheme`、`e2e:scheme-render-entries`、`e2e:project-floors`、`e2e:workflows` 通过；`e2e:space-template` 仍停在既有 mock 链路早期断言，未标通过。

2026-11-30 [FLOW-008 评审修复](tasks/FLOW-008-product-scheme-routing.md#2026-11-30-评审修复) 产品选型底部「AI 效果图」按入口改为概念预览，「生成方案效果图」仍绑定当前方案确认；空房间不再按家具数量禁用 3D 白模。弹窗与白模组件、后端未改。新增 `e2e:scheme-render-entries`，验证确认前概念请求不带 `confirmationId`、确认后正式请求带确认 ID、空房间白模 `data-furniture=0`。前端构建、新专项、`e2e:render-preview`、`e2e:white-model` 通过；`e2e:product-scheme` 仍停在既有商品组合旧断言，未标通过。改动提交在 `fix/product-scheme-routing`。

2026-11-30 [CAT-013 商品信息显示精简](tasks/CAT-013-catalog-display-simplification.md) 基于 `upstream/main`（`e4c8599`）的新分支。商品库卡片只保留名称、价格与本地/在售必要标识，去掉编号、品类和来源；浏览接口不再接受状态参数并固定只返回在售公共商品，分页响应与列表 DTO 移除 `activeTotal`、创建/更新时间（共享快照跨账号缓存，运行时置空会泄漏权限结论）。详情保留「RSDP 商品」标识、删除「商品来源」，规格材质缺失时回落主档材质，「商品记录」按 `LocalProductService.canWrite` 由后端裁剪时间戳，前端条件渲染。下架可用性校验、收藏夹与组合选品的编码/状态展示保持不变。Java 全量 526 项、0 失败、14 跳过（含未配置数据库的专项）；前端构建与工作流/筛选/组合/收藏/隔离/刷新及模拟冒烟通过；`e2e:product-scheme` 在基线同样失败，判定为既有问题（后由 FLOW-008 修复）。真实商品源联调与业务验收未执行。同日追加：应用户要求短暂加回过「在售状态」控件与卡片「在售」标签，用户确认后两者均已删除，回到上述口径；构建、工作流、筛选专项与模拟冒烟在最终态复跑通过。已提交并推送至 origin，PR 待建。同日合并 `upstream/main`（`62a71dd`，FLOW-008 等 18 个提交）：仅 `docs/status.md` 冲突，两个 e2e 脚本自动合并；合并后 Java 全量 528 项、0 失败、14 跳过，前端构建与工作流、筛选、冒烟通过，`e2e:product-scheme` 经 FLOW-008 修复后首次通过（冒烟首轮曾因首页标题 10 秒超时抖动失败一次，重跑通过，探针确认页面渲染正常）。

2026-11-27 [RECOMMEND-004 本地与公共商品混排](tasks/RECOMMEND-004-style-preference-ranking.md#office-本地商品接入) 已接入工作区本地规格。过滤品类、尺寸、有效性及权限后，两套真实索引在同一列表排序。隔离联调验证 76 条公共与 2 条本地规格混排、越权和无效规格排除、有价规格绑定和方案复核。Java、构建、推荐、工作流和模拟冒烟通过。3002 已更新，生产待部署。

2026-11-27 [CAT-015 Office 本地商品向量](tasks/CAT-015-office-local-product-vectors.md) 接入工作区私有图片索引与描述、参考图搜款。隔离真实联调验证手工保存和 Excel 确认导入、换图、跨工作区隔离与公共库关闭时搜索。本机 Office 已回填 9 件商品的 13 张有效图，全部为 1024 维，3002 预览已更新。Java、前端构建和三项浏览器模拟回归通过，生产待部署。

2026-11-27 [RECOMMEND-004 排版后的款式推荐](tasks/RECOMMEND-004-style-preference-ranking.md) 接入座椅偏好、描述和参考图。先按已确认排版、品类、尺寸及权限筛选规格，再复用 RSDP 索引排序。隔离环境使用真实索引和百炼验证文字及参考图均参与排序，76 个规格的顺序变化且集合一致，旧方案被拦截。Java、构建、推荐专项、模拟工作流和冒烟通过。本机预览 3002 连接本机商品索引，生产待部署。

2026-12-01 [FLOW-007 项目清单回读已选商品](tasks/FLOW-007-product-scheme.md#2026-12-01-项目清单回读已选商品) 批量目录缺少公共规格时显示选型快照并按实际选中的规格补查价格。构建和两个模拟 UI 回归通过，用本机原项目验证了 7 把 WG-26306 和 8 张职员台的清单显示。

2026-12-01 [CAT-011 组合单价展示](tasks/CAT-011-self-select-combo.md#2026-12-01-组合单价展示) 已用本地数据库副本验证商品库与产品选型显示同一组合内所选本地规格的当前参考价。

2026-11-27 [CAT-011 自选组合合并修复](tasks/CAT-011-self-select-combo.md#2026-11-27-合并后修复) 已合入 PR #18，保留最新全部筛选和组合拖宽。列表与保存统一核验商品可用性，其他工作区本地商品仅保留引用、隐藏名称/规格/图片；失效公共商品保留历史信息并明确标记，仍可编辑其他条目。Java 全量 518 项、0 失败、14 跳过；隔离 PostgreSQL 专项 1 项实际通过；构建、组合/筛选/收藏/工作流与模拟冒烟通过。真实商品源端到端未验收。

2026-11-27 [CAT-014 Office 商品库智能搜款](tasks/CAT-014-office-semantic-search.md) 接入 RSDP 图片向量的文字和参考图搜索，沿用商品筛选与权限。双服务、隔离 PostgreSQL 和真实百炼验证文本、图片、筛选、目录黑名单、跨用户及工作区查询重放和关库后的本地搜索。两端 Java、前端构建和模拟 UI 回归通过。本机三服务已重启，已登录核对 91 款在售目录与两种搜款。生产待部署。

2026-11-27 [CAT-013 商品图片向量](tasks/CAT-013-product-image-vectors.md) 补齐 RSDP 正式商品图的缺失回填、异步重建、后台同步和在售覆盖统计。本机使用真实百炼补齐 19 张详情图，回读 91 款在售商品、110 张有效图片全部覆盖。RSDP Java 全量 2,287 项通过，隔离服务验证版本更新、坏图跳过与既有图搜和文搜。生产发布待执行，Office 商品库接入见 CAT-014。

2026-11-27 [QUOTE-002 合并后修复](tasks/QUOTE-002-quotation-proposal-gate.md) PR #26 已合并。报价试算与确认通过共同楼层事务锁绑定方案确认 ID，来源写入报价单；旧方案草稿、旧房间选择请求被拒绝，删除空间不再阻塞整层确认，确认/取消选择会退役旧楼层确认。保留此前历史楼层小计与参考图修复。构建、五项专项模拟 UI、主工作流和模拟冒烟通过；Java 全量 495 项，0 失败、13 环境门控跳过；新增 PostgreSQL 专项在隔离实例实际通过，覆盖迁移幂等、来源回读和事务锁等待。真实业务链路未验收，本轮修复未部署。

2026-11-25 [QUOTE-002](tasks/QUOTE-002-quotation-proposal-gate.md) 确认报价新增方案确认门禁：报价行涉及的楼层必须持有当前有效的方案确认快照，缺失或失效即后端拒绝；项目清单页提示待复核空间与排版未确认空间，报价页按楼层提示方案确认缺失/失效并禁用确认入口（前端提示 + 后端权威校验双保险）。前端构建、报价（含门禁三段用例）、产品方案与项目楼层模拟 UI 回归通过；本机仅有 JDK 17，Java 断言未执行（工具链阻塞，同 FLOW-006 记录），真实联调与业务验收待执行。

2026-11-26 [CAT-011 三轮评审](tasks/CAT-011-self-select-combo.md) 组合保存按 bundleId 串行排队且 persist 内部更新本地 revision，第二次保存不再静默丢弃； bundles 保存只校验新增条目、失效旧条目保留，与前端“失效可编辑”一致（新增后端 4 项测试）；面板宽度 v-model 联动外层网格轨道，拖宽实测生效。组合/工作流 e2e、前端构建、后端全量测试通过。

2026-11-26 [CAT-011](tasks/CAT-011-self-select-combo.md) 商品库自选组合按组长评审整合为复用 product-bundles 后端（变体/数量/revision 乐观锁/可进方案），移除本 PR 自建的 office_combo 表与接口；前端 ProductComboPanel 提供多组合卡片管理（命名创建/重命名/删除、网格拼贴、展开收起、拖拽与空位＋选品弹窗含规格选择），保存仅用返回结果更新本地，创建/改名/增删不再整表回拉。e2e:product-combos（含连续拖入、失效商品、10 上限）、e2e:workflows、e2e:favorites-page 与前端构建通过，后端全量 Java 通过（本 PR 无后端改动）；真实联调未执行，未部署。

2026-11-24 [RENDER-012](tasks/RENDER-012-prompt-ab-experiment.md) 增加A/B/C/D/E提示词与参考图实验及生成计时：E已确认为正式默认方案（完整技术提示词+Direct），A完整技术提示词关闭Direct，B精简视觉任务，C精简且仅生图不传平面图，D精简+Direct，均保留实验回测；实验seed、样本、实际图片角色/哈希进入快照并参与幂等，普通入口省略实验参数时也使用E并保存生成选项。任务快照保存请求、提交、轮询、服务完成、图片就绪/失败时间，页面显示实时等待、总耗时和阶段明细，Direct耗时包含在服务生成中且暂不能独立拆分。后端全量测试、前端构建、Edge全mock UI和差异检查通过；未调用真实VL或收费生图，真实对照待手动执行。

2026-11-24 [RENDER-011](tasks/RENDER-011-spatial-layout-control.md#v10-独立观测与无编号生图跟进) v10 修复真实 v9 样本中九件生成十二件及F编号残留：实际生图图1/图2改为无编号，带F白模仅用于审核；几何审核不再获得预期数量或坐标，必须穷举结果中的额外/重复实例，类别不匹配不再推翻正确几何。商品审核明确后续参考图不属于结果图构图。后端343项0失败/0错误/3跳过、前端构建、Edge全mock UI和差异检查通过；未调用真实VL或收费生图，真实效果待新建任务验收。
2026-11-24 [RENDER-010](tasks/RENDER-010-product-visual-agent.md#2026-11-24-fp-显式生图与商品目标隔离跟进) 生图与审核统一使用带 F 编号结构图，商品板增加 P 编号和逐件 F→P 提示；商品理解升级 v2，先识别套组/目标/参考适用性，可靠目标框可确定性裁剪，无法可靠隔离时阻断。原图与生成图摘要及裁剪信息可追溯，页面增加 F/P 和商品图片审核展示。目标不明确或理解结果未通过校验时禁止静默回退原套组图。Java 全量327运行/0失败/3跳过、前端构建、效果图 Edge mock UI 和差异检查通过；未调用真实VL或收费生图，真实改善待人工验证，代码未提交、未部署。
2026-11-20 `experiment/render-static-product-prompt` 静态生图提示词跟进：固定简洁的照片级3D室内效果图品质提示；生图文字移除空间毫米数、离墙/组间距、旋转角度和商品名称/规格/宽深高，后台facts、manifest、绑定及审核不变；negative_prompt补充画质与结构问题。商品参考版本为selected-products-multiview-v6-clean-visual-prompt，商品、空间与布局参考的折叠核对区域已恢复显示。专项Java 58项、前端构建和效果图UI mock通过；真实Qwen效果待重启后端新建任务验证，改动未提交、未部署。

2026-11-20 [RENDER-009](tasks/RENDER-009-furniture-product-bindings.md) 45°效果图家具/商品绑定与生成后核对：后端从已校验快照自动生成F家具/P商品统一绑定，生图输入改用无F/P文字的结构图和商品板，内部审核保留带F标签参考，商品映射不变；2D和3D白模AI入口统一使用后端45°结构图，不再上传相机截图。PNG成功后增加一次视觉核对，数量/布局/明显商品错误以PASS/FAIL/UNCERTAIN/UNAVAILABLE展示，不影响原PNG且不自动重新生图。Java全量283运行/0失败/3跳过，专项51项、前端构建、效果图/白模/工作流UI mock通过，已人工查看多家具结构图；真实Qwen视觉改善与业务验收待执行；绑定基准已提交为847dffb，无编号输入跟进未提交、未部署。

# 开发进度与下一步

2026-12-01 [PR #39 画布工具栏合并修复](tasks/GEOM-014-space-merge-subtract.md#2026-12-01-pr-39-合并修复) 临时平移高亮随拖动启停。空间核对的历史和缩放控件在窄屏按可用宽度换行，320px 和 390px 冒烟验证撤销可点击。空间合并回归改用轮廓内点。前端构建及五项模拟 UI 回归通过。

2026-11-30 [Office 本地商品选品](tasks/RECOMMEND-005-local-product-selection.md) 接入当前工作区有效规格，支持推荐、绑定及缺价草稿。用现有办公区和商品只读重放，模拟 RSDP 不可用时有 19 个本地候选。Java、隔离 PostgreSQL、前端构建和推荐模拟 UI 通过。旧组合 UI 脚本在前置断言超时，当前运行服务尚未更新。

2026-11-30 [Excel 合并规格和圆形尺寸](tasks/INTEG-003-office-product-review.md#合并规格和圆形尺寸) 读取同区块纵向合并规格，支持直径与高度原文。用真实「幻影系列-灵动系列」原表通过隔离 MockMvc 预览接口核对，211 件中仅 `53FMT164` 仍待核对尺寸。未部署。

2026-11-30 [Excel 合并图片区默认选用](tasks/INTEG-003-office-product-review.md#合并图片区默认选用) 修正合并图片区共用图、缺失型号尾字母、完整型号区间和明确款式标注。真实「幻影系列-灵动系列」原表只读核对 211 件，210 件默认选图，1 件型号冲突待确认。隔离 MockMvc 预览接口和图片回读通过。Java 全量 521 项，0 失败、14 跳过。浏览器和正式入库未验证，未部署。

2026-12-01 [Excel 参考价导入](tasks/INTEG-003-office-product-review.md#excel-参考价导入) 修复双语表头自动区分参考价和出厂价。真实「幻影系列-灵动系列」预览 211 件、220 个规格，220 个参考价均来自 J 列，无待确认价格表头。既有「宋韵」验证覆盖参考价选择、保存重试和详情及卡片回读。本轮实际入库与发布待执行。

2026-12-01 [Excel 可跳过未确认的参考价](tasks/INTEG-003-office-product-review.md#excel-参考价导入) 供应商原表用途不明确的价格列默认留空，商品资料齐全时可直接入库。返回预览保留编辑和勾选。前端构建、模拟工作流及冒烟通过；工作簿解析专项 12 项通过。Office 测试站前端补丁用真实宋韵原表验证，未选价列即确认入库 10 件，回读 11 条规格参考价均为空。

2026-11-27 [本地存量参考价回填](tasks/INTEG-003-office-product-review.md#本地商品参考价) 按原「宋韵」报价册核对并补齐本地 10 件商品的 11 条规格参考价。另核对 Office 所连 RSDP 测试站，按原「意境」「格致」报价册补齐 70 个款式的展示价，公开接口回读 172 个在售款式均有展示价。

2026-11-27 [本地商品参考价](tasks/INTEG-003-office-product-review.md#本地商品参考价) 本地规格可填写参考价，卡片和详情显示金额或待补状态。两套本地前后端已更新，隔离 PostgreSQL 保存回读和真实缺价详情通过，Excel 价格导入未接入。

2026-11-27 [RSDP 商品详情材质](tasks/INTEG-003-office-product-review.md#rsdp-商品详情材质) 本地 Office 详情显示商品主档材质和原始商品描述。已更新本地前后端，并用真实 WG-1835-M 验证显示实木、白蜡木和编织麻绳。

2026-11-27 [FLOW-007 空间核对入口](tasks/FLOW-007-product-scheme.md#2026-11-27-从空间核对进入产品方案) PR #30 将空间核对接到产品方案，保留复核、楼层与房间选择，并接回家具分组改尺寸和批量换品。两分支前端构建、模拟工作流和冒烟通过；主分支候选的空间核对、房间切换、产品方案与拖动专项通过。Java 510 项，0 失败、14 跳过。旧用例模拟数据问题与验证范围见任务记录。

2026-11-27 [TENANT-005 合并与迁移回归补强](tasks/TENANT-005-project-member-permission-tests.md#2026-11-27-合并与迁移回归补强) 本地合入 PR #29，补测重跑迁移保留人工设置的仅查看及撤权状态，并核实 CHECK 约束。隔离 PostgreSQL 专项及反向验证通过，Java 全量 501 项（0 失败、13 跳过）、前端构建、权限/工作流/报价/冒烟模拟 UI 通过。楼层参考图模拟 UI 场景 2 仍等待第二次 PUT 超时。

2026-11-27 [LAYOUT-045](tasks/LAYOUT-045-furniture-arbitrary-rotation.md) 单空间设计选中家具支持任意角度旋转：复用空间核对的「输入预览 + 应用落库」交互，store 的 rotateFurnitureGroup 新增 angleDeg 参数（默认 90，既有调用方不变），画布操作条新增角度输入与应用按钮，Esc/失焦/点画布丢弃预览。构建与多选/预览拖动/3D 白模模拟回归通过；smoke/workflows 与基线同样失败（既有环境问题）。未提交、未部署。

2026-11-26 [TENANT-005 项目成员权限写入与校验测试](tasks/TENANT-005-project-member-permission-tests.md) 核实项目设置弹窗七种项目权限（查看/编辑/报价查看/毛利查看/方案导出/报价导出/成员管理）的写入链路与检查点：勾选经 `PUT .../members` 由 `OfficeProjectPermission.encode()` 编码为位掩码写入 `office_project_member.permission_flags` 并随项目 DTO 回读；七权限均有真实后端校验（毛利查看为软校验，置空成本/毛利字段返回，前端报价表有自然兜底，不构成泄露）。补齐测试缺口：后端新增 14 用例（权限位写入/缺省保留/非法组合拒绝/仅主号可授权或换负责人、encode 业务规则、方案导出端点 403 与 CSV、access 层权限位矩阵、PUT 路由枚举反序列化透传），含反向验证（破坏 encode 后相关用例如期失败，随后恢复）；新增 `OfficeProjectMemberPermissionsPostgresTest` 固化迁移回填与落库回读；前端新增 `e2e:project-permissions` 五场景（勾选级联与 PUT 请求体、取消查看级联清空、无改动不请求、只读协作者入口全关、报价查看/导出分离与毛利列隐藏、仅成员管理协作者 PUT 不含 permissions）。实际执行（2026-11-26 本机）：后端全量与前端构建、五场景 mock e2e、`e2e:workflows`、`MOCK_API=1 e2e:smoke`、`e2e:quotes` 通过；Postgres 专项因未配置 `RSDP_TEST_POSTGRES_URL` 跳过，不计为数据库验收；`e2e:floor-references` 场景 2 两次超时失败，为本分支既有问题（本任务未改前端生产代码），未深入排查；未做真实后端联调。

2026-11-26 [CAT-012 商品筛选 PR 合并修复](tasks/CAT-012-smart-search-filter.md#2026-11-26-pr-27-合并修复) 已合入 PR #27，修复编译、非在售漏查、选项请求竞态和快捷筛选分页，并补强制刷新回源。Java 全量 483 项（0 失败、12 跳过）、前端构建、筛选/工作流/收藏/模拟冒烟回归通过；真实部署验收未执行，未发布远程。

2026-11-26 [PROJECT-005 合并后修复](tasks/PROJECT-005-floor-reference-images.md#2026-11-26-合并后修复) PR #22 已合并。参考图上传及保存期间禁用交错编辑，避免上传完成时被删除保存吞掉；历史金额改为“最近确认的楼层商品小计”，显示报价版本、确认时间和历史快照提示，演示模式不伪造确认报价。构建、参考图/报价/项目楼层专项模拟 UI、模拟工作流和冒烟通过；Java 专项 53 通过、1 数据库测试跳过。真实联调未执行。

2026-11-26 [WORKSPACE-006 阶段保存与列表重取竞态修复](tasks/WORKSPACE-006-project-status.md#决策变更2026-11-25恢复人工维护阶段) 修复评审指出的竞态：进入项目列表触发 `refreshProjects()` 静默重取后立刻保存阶段时，迟到的旧列表响应会用保存前的阶段覆盖刚保存的值。`workspace` store 新增 `statusOverrides`（按项目记录保存时间与阶段），重取响应按请求发出时间比对，保存时间晚于请求发出时间的项目以人工保存值为准；`init()` 首次加载下拉尚未渲染，不受影响。`e2e-project-status` 新增延迟响应回归（列表响应延迟 800ms 返回保存前快照，断言下拉保持刚保存的阶段且不被覆盖）。实际执行（2026-11-26 本机）：`mvn -f backend/pom.xml test` 446 项、0 失败、0 错误、11 跳过（含未配置 `RSDP_TEST_POSTGRES_URL` 而跳过的 PostgreSQL 专项，不计为数据库验收）；`pnpm build` 通过；自建预览服务（3015）上 `e2e:project-status` 通过，且暂撤修复后该回归如预期失败（证明用例有效）、恢复后复跑通过；`e2e:project-refresh`（自起服务）通过。未做真实后端联调。

2026-11-26 [WORKSPACE-006 存量项目阶段回填](tasks/WORKSPACE-006-project-status.md#决策变更2026-11-25恢复人工维护阶段) 恢复人工维护阶段时存量项目沿用切换前的显示阶段（用户确认的口径）：新增一次性迁移 `20261126_project_status_backfill.sql` 并注册进 `SchemaInitializer`，按原派生规则把"存在楼层且全部楼层有未失效方案确认、仍为默认 DESIGNING"的项目置为 DELIVERING；经 `office_data_migration` 标记表保证只执行一次，重启重跑不覆盖负责人此后的人工修改，也不动已是 COMPLETED 等人工值的行。同步更新产品需求文档（阶段人工维护、已完成看板为真实计数、存量回填口径）与 `OfficeProposalConfirmationMapper` 注释。实际执行（2026-11-26 本机）：`mvn -f backend/pom.xml test` 通过、0 失败 0 错误；`OfficeProjectStatusPostgresTest` 新增回填用例（全确认/部分确认/无楼层/确认失效/人工已完成五类项目、二次执行幂等、回填后人工修改不被覆盖），因本机未配置 `RSDP_TEST_POSTGRES_URL` 跳过，回填 SQL 未经真实 PostgreSQL 验证，不计为数据库验收。

2026-11-26 [本地商品收藏和组合](tasks/INTEG-003-office-product-review.md#本地商品收藏和组合) 商品库的两类卡片共用个人收藏、项目收藏和自选组合。浏览器模拟、隔离 PostgreSQL 持久化和工作区校验、前端构建及 Java 回归通过。测试站已发布 `59170b2`，真实普通员工账号通过关库后的详情、收藏及保存组合验证。

2026-11-25 [PROJECT-005 保存回归](tasks/PROJECT-005-floor-reference-images.md#验证记录) 补两组楼层保存回归：连续编辑后重新读取保留最后一次修改；参考图保存与楼层改名并发时两边都保留。并发组暴露出真实丢失更新——改名与参考图两条写路径均为读整行→改单字段→整行 `updateById` 写回，交错时用旧快照互覆盖；已按 `updateRequirements` 先例改为 `OfficeDesignFloorMapper.updateName`/`updateReferenceImages` 按列定点更新。`OfficeProjectServiceTest` 新增 4 用例（连续参考图重读、连续改名+交错重读、栅栏模拟并发交错保留、按列写契约），反向验证临时改回整行写后并发与契约两用例确定性失败；新增 `OfficeFloorSavePostgresTest`（RSDP_TEST_POSTGRES_URL 门控）固化真实库交错读写。Java 全量 433 运行/0 失败/11 跳过（跳过均为 Postgres 门控，含本次新增集成测试未真实执行）。项目级改名与项目参考图存在同类整行写风险，列为后续观察项。

2026-11-25 [WORKSPACE-006 恢复人工维护阶段](tasks/WORKSPACE-006-project-status.md#决策变更2026-11-25恢复人工维护阶段) 项目阶段由"按方案确认读时派生"改回负责人/所属工作区主号人工维护：恢复 `PATCH /api/v1/office/projects/{projectId}/status` 端点、`canManageStatus` 权限字段与前端阶段下拉（设计中/交付中/已完成），其他成员只读；删除 `derivedStatus`，`office_design_project.status` 恢复为唯一事实来源；区域进度（zoneTotal/zoneDelivered）保留按方案确认派生。工作台"已完成"看板由占位改为真实计数并参与筛选。`e2e-project-status` 恢复手动维护断言，`e2e-project-refresh` 改为阶段不随确认自动变化、进度仍派生的断言。实际执行（2026-11-25 本机）：`mvn -f backend/pom.xml test` 422 项、0 失败、0 错误、10 跳过（含未配置 `RSDP_TEST_POSTGRES_URL` 而跳过的 PostgreSQL 专项，不计为数据库验收）；`pnpm build` 通过；dev server（3001）上 `e2e:project-status`、`e2e:workflows`、`MOCK_API=1 e2e:smoke` 与自起服务的 `e2e:project-refresh` 均通过（均拦截 API）；`git diff --check` 通过。未做真实后端联调与真实角色页面验收。

2026-11-25 [LAYOUT-048 家具重叠定位](tasks/LAYOUT-048-furniture-overlap-feedback.md) 排版画布实时显示冲突家具对并支持定位，保存与生图校验指出房间、家具和坐标。前端构建、排版与模拟 UI 回归、Java 全量测试通过。

2026-11-25 [公共和本地商品详情统一](tasks/INTEG-003-office-product-review.md#公共和本地商品详情统一) 公共库和本地商品共用详情布局、图片和规格交互。前端构建、图片预览、模拟工作流和冒烟通过。本机更新后，以「1.2米茶几」截图数据和样本图片检查桌面及窄屏。

2026-11-25 [本地商品详情界面](tasks/INTEG-003-office-product-review.md#本地商品详情界面) 桌面并排展示图片和规格，窄屏将规格置于图片下方。支持键盘放大图片和切换多条规格。使用「2米茶台」的已保存资料进行桌面、窄屏浏览器检查，前端构建、模拟工作流和冒烟通过，本机前端已更新。

2026-11-25 [工作区录入占用率](tasks/INTEG-003-office-product-review.md#工作区录入占用率) 本地商品每工作区上限 5000 件，Excel 预览显示占用和预计占用。隔离环境的并发、满额编辑、重试及超额拦截验证通过。前端构建、模拟工作流和冒烟、Java 443 项通过，本机前后端已更新。

2026-11-25 [Office Excel 导入记录](tasks/INTEG-003-office-product-review.md#office-excel-导入记录) 导入记录按工作簿汇总本地入库商品，提供 Office 导入入口和商品详情。隔离环境验证 101 件商品分两批保存为一条记录，重试、回滚和工作区权限通过。前端构建、模拟工作流与冒烟、Java 443 项通过，本机前后端已更新。

2026-11-25 [登录页主题改版](tasks/AUTH-001-user-login.md#2026-11-25-登录页主题改版) 登录页统一为工作区紫色主题，桌面双栏、窄屏上下布局。前端构建、登录专项模拟、账号隔离、工作流和冒烟通过。本地真实后端验证匿名跳转，真实账号提交与公网部署未执行。

2026-11-25 [商品库混合展示](tasks/INTEG-003-office-product-review.md#商品库混合展示) 公共库与本工作区商品在同一网格搜索和分页。隔离数据库、浏览器和 RSDP 测试替身验证 56 件跨六页混排，关闭后普通员工只看到本地商品，重新开启恢复混排。Java、前端构建、模拟工作流和冒烟通过，本机前后端已更新。

2026-11-25 [本地商品卡片与编辑权限](tasks/INTEG-003-office-product-review.md#本地商品卡片与编辑权限) 本地与公共库共用商品卡片和详情布局。本地浏览支持名称与型号搜索。真实隔离环境验证普通员工只读、授权后保存、撤权后拒绝写入和跨工作区隔离。Java、前端构建、模拟工作流和模拟冒烟通过，本机前后端已更新。

2026-11-25 [关闭公共库时的本地商品](tasks/INTEG-003-office-product-review.md#关闭公共库时的本地商品) 商品库默认显示本工作区已保存的商品。隔离 Office 和 PostgreSQL 验证 RSDP 离线时普通员工仍可打开本地商品详情并查看尺寸、材质和图片，第二工作区无法读取。前端构建、模拟工作流和模拟冒烟通过，本机前端已更新。

2026-11-24 [PERF-003 推荐加载恢复](tasks/PERF-003-recommendation-loading.md) 修复运行 JAR 被打包覆盖造成的后端无响应，真实目录 185 规格冷读 2.658 秒、热读 23 毫秒。二维/三维推荐合并同稿保存并增加 15 秒超时重试；前端构建、两项模拟 UI、Java 专项 26 项及文档检查通过。本地 3001/8082 已更新并返回 HTTP 200；真实推荐端到端待已确认布局样本，未发布远程。

2026-11-24 [RENDER-014 家具模块净距](tasks/RENDER-014-furniture-spacing-tool.md) 将后端保存排版的逐件轮廓净距接入生图和生成前查询。本机 20 件任务快照回算为 5 排、每排 4 件，同排净距 0 mm，前后净距 1000 mm。Java、前端构建和效果图模拟回归通过，真实重新生图待试。

2026-11-24 [RENDER-013 房间装修预览](tasks/RENDER-013-room-decor-preview.md) 在现有 3D 白模内增加浅灰商务、暖木自然两套只读装修预设及俯视、人眼镜头。前端构建、20 桌模拟白模回归与既有效果图模拟回归通过，隔离本地预览可试用。

2026-11-25 工作台项目列表刷新修复 项目阶段与区域进度由列表接口读时派生，但 `workspace.projects` 此前只在应用初始化时拉取一次，方案确认、确认失效（画布保存/清单变化）和新增楼层后返回工作台仍显示旧值。新增 `workspace.refreshProjects()`：进入工作台项目列表视图时静默重取（保留旧数据、不重置 office 画布状态，首次加载仍由 `init()` 负责），刷新契约记录在 [架构文档](architecture.md)。新增 `pnpm e2e:project-refresh` 动态回归（自起 `.output` 服务、可变 mock 状态），覆盖确认方案后阶段/进度前进、清单修改致确认失效后回退、已交付项目新增未确认楼层后回退、重取期间不清空列表。实际执行（2026-11-25 本机）：`pnpm build` 通过；`e2e:project-refresh`、`e2e:product-scheme`、`e2e:project-floors`（自起服务）与 dev server（3001）上 `e2e:project-status`、`e2e:workflows` 均通过（均拦截 API）；未做真实后端联调。同步清理 WORKSPACE-006 人工修改阶段的过时描述（标注为历史决策）。

2026-11-25 项目列表进度列 项目工作台列表新增"进度"列：交付中区域/全部区域的百分比，交付中口径与项目阶段派生一致（所在楼层方案存在未失效确认），且该区域购物车数量合计 > 0 才计入分子，购物车为 0 的区域视为设计中。列表接口新增 `zoneTotal`/`zoneDelivered` 返回（每楼层取最新画布 `objects_json` 中 `kind=zone` 对象计数，无画布或解析失败按 0 计），前端按 `zoneDelivered/zoneTotal` 取整展示，无区域显示占位。前端构建、项目阶段与主流程模拟 UI 回归、模拟冒烟通过；Java 测试因本机仅 JDK 17（工程要求 21）未能执行，真实后端联调与 Java 测试待补验。

2026-11-24 [WORKSPACE-006 阶段派生化](tasks/WORKSPACE-006-project-status.md#决策变更2026-11-24阶段改为按方案确认派生) 项目阶段改为按方案确认数据派生：全部楼层存在未失效确认 → 交付中，否则设计中；移除已完成阶段、人工修改端点与前端下拉，列表阶段列只读。Java 派生规则用例与只读阶段模拟 UI 回归更新，验证结果随本轮执行记录。

2026-11-24 [FLOW-007 主分支合并](tasks/FLOW-007-product-scheme.md#2026-11-24-主分支合并验证) 保留商品分页、本地商品入口、异步预算与新版楼层权限。合并后的前端构建、Java、七项浏览器模拟回归与隔离 PostgreSQL 的组合接口验证通过。

2026-11-24 [FLOW-007 界面反馈修正](tasks/FLOW-007-product-scheme.md#2026-11-24-界面反馈修正) 统一工作区紫色主色，修正商品组合 404 的提示和侧栏溢出。项目清单直接进入独立页面，选品差异在页内核对，房间详情在对应房间行下展开。

2026-11-24 [FLOW-007](tasks/FLOW-007-product-scheme.md) 已实现产品方案页、个人商品组合、房间 Plan A/B、楼层确认和绑定快照的正式效果图。清理无入口的旧画布总览与提交弹窗。前端构建、Java 测试、专项浏览器模拟回归及隔离 PostgreSQL 接口验证已通过，真实商品源和百炼出图验收待执行。

2026-11-24 [CAT-011](tasks/CAT-011-product-catalog-layout.md) 已重排产品库，接通目录品类和主色筛选、响应式商品网格与个人／项目收藏侧栏，清理无入口的商品详情弹窗。前端构建、工作流、收藏中心、账号隔离、项目楼层和模拟冒烟通过，已核对桌面与触屏截图。真实目录联调待验证。

2026-11-24 [WORKSPACE-005](tasks/WORKSPACE-005-project-overview-navigation.md) 已实现五入口导航和当前楼层项目总览，保留旧上传地址与选品门禁，移除旧四步顶栏、重复侧栏入口及固定海报。前端构建、工作流、项目楼层、账号隔离、识别进度、账号中心和模拟冒烟通过。浏览器核对了桌面与窄屏总览，真实服务联调和业务验收待执行。

2026-11-24 [WORKSPACE-006 项目阶段](tasks/WORKSPACE-006-project-status.md) 工作台恢复全部项目、设计中、交付中、已完成统计和筛选。项目阶段持久保存，新增及历史项目默认设计中；所属工作区主号或有查看权的实际负责人可修改，其他成员只读，后端独立核验并审计。构建、阶段/项目楼层/工作流模拟 UI 回归及 Java 363 项（0 失败、7 跳过）通过，隔离 PostgreSQL 验证迁移幂等、保存和改名不覆盖阶段。本地 3001/8082 已更新，健康检查正常；真实角色端到端修改待验收，未发布远程。（同日已被阶段派生化决策取代，见上方 WORKSPACE-006 阶段派生化条目）

2026-11-24 [Office 供应商原表导入](tasks/INTEG-003-office-product-review.md#供应商原表预览) 支持重复表头、左右并排区块、合并同型号规格、锚定图和 WPS 内嵌图。隔离环境用普通员工账号验证「3格致」识别 42 件商品、41 张不同图片。38 件分 4 批保存，4 件留待补尺寸。确认回读和待发送记录通过，待发布到测试环境。

2026-11-24 [Office Excel 智能辅助](tasks/INTEG-003-office-product-review.md#qwen-辅助字段与品类) 增加单一和混合品类预览及陌生表头字段映射。隔离浏览器、Office API 和模拟 Qwen 验证权限、候选约束、手工回退及真实样表确认保存。前端构建、工作流、冒烟和后端测试通过，待测试环境验证在线识别。

2026-11-25 [Office 工厂工作区归属](tasks/INTEG-003-office-product-review.md#工厂工作区归属) 本地商品界面、Excel 预览和模板统一省去供应厂字段。隔离浏览器、数据库和模拟接收端验证 `B001` 自动送审和未绑定工作区本地保存。前端构建、模拟工作流、冒烟及后端测试通过，本机 Office 已更新。

2026-11-25 [Office Excel 导入界面](tasks/INTEG-003-office-product-review.md#excel-导入界面) 品类名称和编码同显，新增拖放和重试、商品搜索筛选、并排核对和固定批次操作。桌面及窄屏浏览器模拟验证通过，前端构建、工作流和冒烟通过，本机前端已更新。

2026-11-25 [Office Excel 材质来源](tasks/INTEG-003-office-product-review.md#excel-材质来源) 支持材质列与说明提取、合并说明溯源和 Qwen 辅助核对。真实「宋韵」茶台及模拟模型通过隔离浏览器验证，前端构建、工作流、冒烟和后端测试通过。

2026-11-25 [Office Excel 大文件](tasks/INTEG-003-office-product-review.md#大文件分页与自动分批) 支持分页跳转、跨页选择、显示源文件大小和一次确认自动分批。108.23 MB 真表预览 211 件、106.15 MB 去重图片，隔离数据库验证另一个样表保存 38 件及丢失回执后的幂等重试。前端构建、模拟工作流和冒烟、后端测试通过。

2026-11-24 [Office 本地商品 Excel 上传](tasks/INTEG-003-office-product-review.md#验证记录) 工作簿上限从 10 MB 提高到 150 MB，Office 代理和后端请求体上限对齐为 160 MB。隔离浏览器验证超过 10 MB 的含图工作簿可预览，真实接口确认与重试后仍为 6 件商品、6 张图和 1 条待发送批次。Java、前端构建、模拟工作流和冒烟、Nginx 配置检查通过。当前运行环境待更新。

2026-11-24 [DB-003 本机 Office 库清理](tasks/DB-003-local-office-cleanup.md) 已备份并恢复演练，执行两张旧表和三个废弃列的现有迁移，归档旧排版方案后移除该表，清除五张残留测试表。本机 `public` 为 24 张业务表，包含空间模板。关键数据行数前后一致，本机 8082 健康，隔离副本的登录、图纸、画布、选品和模板读取通过。

2026-11-24 [PERF-002 Office 批量查价和商品库分页](tasks/PERF-002-batch-prices-catalog-pagination.md) 已在 RSDP 接入规格零售价、规格资料批量读取及商品分页。隔离同库对照冷预算 301.44→23.98 ms、RSDP 调用 232→1，商品首屏只返回 20 条。预算与报价试算结果前后一致，权限、报价确认回读和 Excel 裁剪通过。Office 空库 23 张表，两端 Java、前端构建和模拟 UI 回归通过。待先发布 RSDP 后端，再发布 Office。

2026-11-24 [PERF-001 Office 读取性能](tasks/PERF-001-office-read-performance.md) 已拆分项目列表和异步预算，消除商品详情直达重复请求，并合并相同目录范围的并发冷刷新。真实 RSDP 测试目录和本机数据副本验证工作台冷列表可见时间约 2.34–2.42 s 降至 203 ms，预算和目录并发的回源总数由 464 降至 232。默认库实测 23 张表。Java 350 项、前端构建和十项模拟 UI 回归通过，真实 Office API 另行验证项目授权、撤权和跨工作区隔离。未发布生产。

2026-11-24 [DB-002 旧助手消息清理](tasks/DB-002-retire-unused-agent-messages.md) 本机旧表 0 条记录。移除旧助手前后端及启动建表，默认库 24→23 张。隔离 PostgreSQL 验证重复迁移及有历史消息时回滚。Java 346 项、前端构建、模拟工作流、楼层和主流程冒烟通过。真实 Office API 验证旧路由退役、项目需求及模拟 AI 总结和画布清单重置。本机现用后端和生产环境待部署。

2026-11-24 [DB-001 闲置图纸识别存储清理](tasks/DB-001-retire-unused-floor-plan-storage.md) 已移除旧家具识别表和三个未使用字段，默认库 25→24 张。本机 70 条识别记录只读核对通过，结构副本升级后保留两张手动扩展表。隔离 PostgreSQL 验证启动升级、重复运行、遇历史数据回滚和业务记录读回。Java 345 项、前端构建和模拟工作流均通过，含识别进度、空间核对、效果图及主流程冒烟。真实 CAD 解析通过，PNG/PDF 视觉、RSDP 与生图外部服务使用模拟或测试替身。本机现用后端和生产环境待部署。

2026-11-24 [TENANT-004 Office 角色、主号名额与授权](tasks/TENANT-004-office-role-model.md) 已复用原表实现唯一管理员、经销商与工厂共用的 20 个主号名额、主号逐人授予项目和商品录入权限。隔离 PostgreSQL 16 验证了并发开户、旧数据回填及重复迁移，真实 Office API 验证跨区拒绝、撤权、报价和 Excel 字段裁剪、商品录入授撤权。浏览器连接临时 Office 服务验证主号保存勾选和成员查看、导出报价。Java、前端构建、工作流、报价、项目楼层及账号中心模拟 UI 回归通过。真实伟豪数据与生产部署待验收。

2026-11-24 [INTEG-003 审核单七天清理](tasks/INTEG-003-office-product-review.md#审核完成后七天清理) 已实现整单处理满七天后自动删除原单、候选资料及审核图片，仅留精简结论及接收回执。RSDP Java 2264 项、迁移同源检查和隔离 PostgreSQL 定时任务验证通过，生产部署待执行。

2026-11-24 [CAT-010 PR #16 合并修复](tasks/CAT-010-favorites-center-page.md) 收藏弹窗刷新保留未提交勾选，移除/删除操作只清理对应分组并防止并发保存；认证关闭时按需创建禁用登录的本地收藏用户，保留个人和项目收藏外键。前端构建、收藏/账号中心/工作流模拟 UI 回归及 Java 341 项（0 失败、3 跳过）通过，含隔离 PostgreSQL 实际读写测试。未部署服务器，未验收真实商品源及会话页面联调。

2026-11-24 [INTEG-003 Office 本地商品录入与 RSDP 逐商品审核](tasks/INTEG-003-office-product-review.md) 两仓库已编码。Office 主号授权、单条保存、Excel 导入和后台重试接通，RSDP 按批次建单并逐商品审核入库。两端 Java 测试、前端构建、RSDP 迁移结构校验和 Office 模拟工作流通过。隔离双服务及真实浏览器使用合成商品验证通过，Office 模拟冒烟与修改前同在进入整体方案步骤超时。生产发布及伟豪真样本待业务试点验收。

2026-11-23 [LAYOUT-045 共享行历史同步](tasks/LAYOUT-045-delete-module-cart-sync.md) PR #12 合并复核修复撤销/重做只恢复本地共享行数量的问题：按历史差异同步购物车行增减及数量，固定原楼层，防止迟到响应覆盖最新数量，维护连续恢复后的行 ID 关联。前端构建、删除（含共享行、延迟请求及三次新 ID 恢复）、模块推荐、项目楼层和工作流模拟 UI 回归、扣减 6 例及路由判断通过；未做真实服务验收或服务器发布。

2026-11-23 [FLOW-005](tasks/FLOW-005-proposal-furniture-selection-gate.md) 修复 proposal 跨楼层门禁串读：`/proposal?floorId=…` 先加载路由目标楼层的画布、购物车与选品关联，再进行逐空间数量校验；楼层树、路由 watcher 与守卫同向切换会等待同一目标加载，目标加载期间旧 URL 不会反向切回来源楼层，未就绪时中止 proposal 导航。`e2e:project-floors` 新增匹配家具/购物车基线以及楼层树拦截、直达目标拦截和恢复匹配放行回归。`pnpm build` 与该 UI mock 专项通过；未执行真实后端业务验收，未部署、未提交。

2026-11-23 [LAYOUT-045](tasks/LAYOUT-045-delete-module-cart-sync.md#2026-11-23-复核遗留问题修复) 复核后修复三处遗留：回退 `proposal.vue` 商品清单弹窗误改（`productszhang`）；`addToCart`/`addComboToCart`/`changeQty` 购物车写调用固定楼层 ID；`e2e:delete-modules` 补齐共享行扣减（PUT qty）、跨楼层删除固定原楼层、清空排版同步清理关联行三个场景断言。纯函数 6 例、扩展后删除模块 UI mock 回归、前端构建与差异检查通过；未执行真实服务验收，未部署、未提交。

2026-11-23 [LAYOUT-045](tasks/LAYOUT-045-delete-module-cart-sync.md#2026-11-23-购物车删除清空计数修复) 修复用户复核发现的四处购物车同步缺陷：删除/清空入队时固定楼层 ID 避免跨楼层串请求；共享购物车行按引用数扣减而非整行删除；清空排版同步清理家具有效关联行；选品计数键与分组键统一（含高度），不同规格分组不再串用计数。新增 6 个纯函数用例、前端构建、删除模块与工作流 UI mock 回归及差异检查通过；`e2e:module-recommendations` 为改动前后同样存在的脚本既有缺陷；未执行真实服务验收，未部署、未提交。

2026-11-20 [FLOW-006](tasks/FLOW-006-server-proposal-cart-validation.md) 方案确认的 Java 目录核验新增逐空间购物车复核：服务端读取最新画布和 `office_cart`，要求家具数与购物车 `qty` 完全一致，并逐件验证 `cartLineId`、空间和商品 ID，防止在 `/proposal` 商品详情里加量后仍确认。商品当前状态、尺寸和价格核验保持不变。新增专项测试覆盖超量、匹配和无效关联；本机仅有 JDK 17，而项目要求 JDK 21 且使用虚拟线程，Java 测试在编译阶段受工具链阻塞，尚未执行断言或真实业务验收。未部署。

2026-11-20 [LAYOUT-045](tasks/LAYOUT-045-delete-module-cart-sync.md) 删除画布家具时按 `productSelection.cartLineId` 同步删除购物车对应行；画布删除和侧栏删除统一走 store 路径，同商品其他购物车项保留。撤销恢复服务端购物车行并回写新行 ID，连续购物车请求串行化。前端构建、删除专项 API mock UI 回归及差异检查通过；未进行真实服务验收，未部署。

2026-11-19 [FLOW-005](tasks/FLOW-005-proposal-furniture-selection-gate.md) 方案页家具选品门禁已在 `becbe3d` 提交：进入 `/proposal` 前逐空间比较画布家具数与购物车 `qty`，并要求每件家具保留有效购物车选品关联；不一致时跳回当前楼层设计画布并展示缺失家具名称、毫米规格和数量。本次将弹窗每个空间卡片作为布局选品入口，点击或 Enter/Space 会先关闭弹窗，再按当前楼层和空间 ID 跳转设计页；弹窗最高为 `80dvh`，空间卡片列表独立承接鼠标滚动，标题和底部操作固定。构建、文档链接和差异检查通过；用户明确要求不运行 Playwright，浏览器交互仍待复核；本次改动未提交。
2026-11-23 [CAT-010](tasks/CAT-010-favorites-center-page.md) 新增收藏中心 `/favorites`：个人收藏支持全部/默认/自建收藏夹切换、新建与删除收藏夹（悬停删除按钮 + 确认弹窗，默认夹保护）和搜索，项目收藏支持项目选择器与空状态。弹窗内收藏夹可展开查看商品并逐件「取消收藏」；页面卡片爱心为一键取消收藏（确认弹窗按当前夹/全部/项目区分范围），底部「调整收藏夹」打开统一弹窗；商品库卡片实心爱心点击同样弹出「取消收藏」确认（确认即清空个人收藏，无需进收藏中心，另设「调整收藏夹」入口）。侧栏账号浮层对所有角色开放「收藏」入口（含个人收藏数徽标），商品报价/工作区账号仍仅经销商可见且非经销商零请求。后端新增两个只读商品列表接口与删除收藏夹接口（事务 + 归属校验），按收藏时间倒序并复用可见性过滤，数据库零改动。复审修复跨项目弹窗默认项目、列表计数竞态、本地开发固定 LOCAL-DEV 用户和保存后徽标失效。TDD 先行；Java 全量 335 项（0 失败、3 跳过），收藏页/账号中心/工作流/隔离/楼层/报价 e2e 与前端构建通过；真实后端页面联调未执行，代码未提交。

2026-11-23 [CAT-009](tasks/CAT-009-project-favorites.md) 商品图片悬停/聚焦显示「＋ / 爱心」，统一弹窗分设项目与个人页签，项目页签可选择全部可访问项目，当前项目优先且默认选中。新增 `office_project_favorite_item`，按项目、成员和商品联合主键隔离；项目 A/B 切换只刷新项目收藏，个人爱心和默认/自建分组保持原逻辑。后端 8 项专项及全量 314 项（0 失败、3 跳过）、前端工作流与构建通过；8082 已重启并完成真实建表和登录页面读取验证；真实写入及双项目/双成员持久化隔离待验收，代码未提交。

2026-11-22 [TENANT-003](tasks/TENANT-003-workspace-account-center.md) 经销商主号的「商品报价」「工作区账号」从侧栏独立入口合并到底部账号行，悬停时在账号行上方展开单列直达菜单，仅保留两个页面入口及最近报价/在用成员徽标，不显示当前账号块或右侧预览。非经销商与管理员不渲染入口、不请求面板数据并保持原账号行。新增账号中心、工作流、项目楼层、账号隔离和报价 UI 回归及前端构建通过；未改后端接口或数据库。

2026-11-23 [CAT-005](tasks/CAT-005-product-image-gallery.md) 款式推荐窄画布预览改为点击降级：正常尺寸卡片需要缩小时不再缩放文字，触屏同样使用点击；完整预览使用整个视口，桌面左右布局、窄屏上下布局，高度不足滚动，价格等字号保持不变。Esc 仅关闭预览，不再取消画布家具选择。几何专项、前端构建及推荐 UI mock 通过，覆盖 1280×620 窄画布、390×400 滚动、触屏与键盘；未执行真实页面业务验收。

2026-11-20 [CAT-005](tasks/CAT-005-product-image-gallery.md) 款式推荐商品图悬浮预览改为响应式联合计算：卡片先完整排版，画布放不下时图片、文字、间距和数据栏使用同一比例整体缩小；推荐浮层限制在中央画布 12px 安全边距内，通用预览仍限制在视口内。新增超宽图、窄窗口、画布边界、超高图及无数据栏几何回归；专项脚本和前端构建通过，本地 1536×864 真实页面悬停复核卡片未覆盖左右侧栏。

2026-11-23 [CAT-009](tasks/CAT-009-structured-variant-dimensions.md) 商品详情在尺寸原文缺失时显示主库的结构化规格。本地 Edge 实测 `OF-TBD-0221` 显示 `1200 × 600 × 450 mm`。Java 298 项，0 失败、0 错误、3 跳过，前端构建及模拟工作流通过。模拟冒烟与修改前构建同在选择职员桌步骤超时。

2026-11-23 [LAYOUT-047 主分支同步](tasks/LAYOUT-047-meeting-furniture-reference.md#同步主分支) 合入分楼层导航、点击及拖拽摆放和 L 型桌分块判定。会议预设从「自动布局」的家具模块选择。合并后前端构建、算法、UI 模拟回归与 Java 通过。

2026-11-23 [LAYOUT-047 图例细节](tasks/LAYOUT-047-meeting-furniture-reference.md#目录线稿细节与底图默认值) 为 12 款相似桌型补充俯视特征，布局选品底图默认 15%。前端构建、家具目录和布局规划 UI 模拟回归通过。

2026-11-23 [LAYOUT-047](tasks/LAYOUT-047-meeting-furniture-reference.md) 接入 37 个会议家具图块和 21 套组合，环桌桌段与会议椅随尺寸联动。前端构建、三组算法、五项 UI 模拟回归及 Java（282 通过、3 跳过）通过。真实项目业务验收待执行。

2026-11-22 [WORKSPACE-003](tasks/WORKSPACE-003-project-floors.md#2026-11-22-项目步骤栏并入顶栏) 将项目和楼层信息及四个步骤并入同一个工作区顶栏，下面的高度用于画布和右侧面板。构建、工作流、项目楼层和模块推荐模拟回归通过，核对了桌面单行与窄屏换行。

2026-11-22 [WORKSPACE-003](tasks/WORKSPACE-003-project-floors.md#2026-11-22-切换项目的设计入口与清单) 空间总览、布局选品与预算清单绑定所选楼层。切换期间隐藏旧数据，预算显示实际项目和楼层，并在切换时重新读取所选楼层的清单。前端构建和模拟跨项目、工作流、账号隔离、图纸交接与推荐回归通过。完整冒烟仍在已有的选择职员桌步骤超时，真实接口未复测。

2026-11-22 [WORKSPACE-003](tasks/WORKSPACE-003-project-floors.md#2026-11-22-项目工作台入口合并) 「项目工作台」统一承载项目创建与楼层图纸识别，顶部顺序为「项目工作台 → 空间总览 → 布局选品 → 预算清单」，顶部与左侧同名入口均打开项目列表。前端构建及项目楼层、账号隔离、图纸交接、识别进度和工作流模拟回归通过。冒烟在 `main` 与本次改动上均在选择职员桌时超时。真实接口未复测。

2026-11-22 [CAT-008](tasks/CAT-008-personal-favorites.md) 商品库改为宽屏完整管理卡（1536px 以上八列、1440px 保持五列）并新增个人收藏：主题铜色轮廓/实心爱心常显，方案 B 弹窗支持商品摘要、默认分组、用户自建分组、多选、新建和数量；PostgreSQL 双表及 Java 接口按会话用户隔离，完整勾选事务保存。收藏服务 10 项、Java 全量 296 项（0 失败/3 跳过）、前端构建和 UI 工作流通过；独立 18082 后端完成真实 PostgreSQL、商品源、刷新回显、手机弹窗及 12 轮并发保存联调，临时数据已清理。加载失败空保存、异步串会话和并发覆盖审查问题已修复并回归。8082 已重启且默认 3001 收藏弹窗验证通过，代码未提交/推送；分组改名/删除、收藏列表和项目共享不在本期。

2026-11-20 [WORKSPACE-004](tasks/WORKSPACE-004-project-requirements-ai-summary.md) 左侧项目需求面板移到项目与楼层上方，原文与 AI 关键点使用同一总结按钮双向 3D 翻转。后端接入 `qwen3-vl-plus` 事实抽取，结构化 JSON、权限、原文版本原子复核、PostgreSQL JSONB 缓存和同 JVM 请求合并已实现；真实模型在本地项目生成并保存成功。Java、前端构建和模拟 UI 回归通过，具体范围与未覆盖项见任务记录。尚未实现预热、SSE、双模型或多实例请求合并，用户业务验收待确认。

2026-11-19 [LAYOUT-046](tasks/LAYOUT-046-contextual-catalog-expansion.md) 产品选型按空间名称/用途及选中家具自动展开相关图例分类：主管室展开主管桌，总经办展开高管桌，前台、会议室等分别映射，选中椅子展开座椅。复用原生 `<details>`，只改变目录展示，不自动选择或摆放。前端构建、直接摆放/分类专项及替换/推荐专项通过；本机 Edge、全部 API 模拟，未执行全量 UI 或真实业务验收。

2026-11-19 [LAYOUT-045](tasks/LAYOUT-045-l-desk-footprint.md) L 型桌改为「主台面 + 侧翼」两块占地面：新增 `furnitureFootprint` 统一几何，手动落位、自动排版、椅子活动区、组合净距与后端确认校验全部按块判定，内角不再算占用，椅子可放入。前端构建、占地面单测、既有排布/吸附单测与后端 284 项回归通过；真实拖拽与保存确认未人工验收。

2026-11-19 `test` 合入 `main` 的画布、商品库与报价改动，保留经销商主号的公共库开关，商品管理入口指向 RSDP 测试站，并修复静态站刷新 `/canvas/` 后的项目导航与空间核对列表。前端构建和静态生成通过，Nginx 上的冒烟与工作流以及家具多选、报价模拟回归通过。Java 283 项、0 失败、3 跳过。真实测试站发布和业务验收未核验。

2026-11-19 布局选品画布与空间核对共用空格左拖、中键平移，工具栏补充拖动快捷键和「恢复」。普通左拖移动家具，单按空格旋转，家具拖动可撤销和恢复。前端构建及家具多选、逐件添加、预览拖动、冒烟和工作流 UI 模拟回归通过，本地前端已更新。见 [LAYOUT-008](tasks/LAYOUT-008-multi-furniture-selection.md#2026-11-19-布局选品画布平移)。

2026-11-19 [GEOM-007](tasks/GEOM-007-free-contour-transform.md#2026-11-19-撤销与恢复) 空间画布在撤销旁新增恢复，支持连续恢复，新的画布编辑清除旧恢复记录。前端构建、Chrome 和 Edge 模拟冒烟及模拟工作流通过。本地前端已更新。

2026-11-19 [GEOM-007](tasks/GEOM-007-free-contour-transform.md#2026-11-19-画布右键与浏览器手势) 空间画布移除右键平移，画布内外均保留浏览器默认右键行为。点击画布后可按空格左拖，也可用中键平移。各工具名称下方显示对应快捷操作，窄屏换行。前端构建和 Chrome、Edge 模拟冒烟通过，工具栏排版在 1440、660 和 390 像素宽度核对。旧空间复核专项受空项目模拟阻塞。本地前端已更新。

2026-11-19 [伟豪目录与主分支报价合流](tasks/INTEG-002-weihao-catalog.md#主分支合流) 保留工厂工作区、公共库只读权限、项目报价、主色筛选和工作台导航。合并后的前端构建、报价、推荐、选品、工作流、冒烟及楼层模拟回归通过。

2026-11-19 [录入审核修复](tasks/INTEG-002-weihao-catalog.md#录入审核修复) 清理两端旧 Office 写实现和转发依赖，保留商品只读、旧页面跳转和导入历史。RSDP 收紧单条录入校验及 Excel 确认版本。两端构建和 Java 测试通过，Office 模拟工作流与冒烟通过。

2026-11-19 [公有库和伟豪私有商品边界](tasks/INTEG-002-weihao-catalog.md#公有库和伟豪私有商品边界) 本机 28 个旧写入请求均被拒绝。164 件旧 B001 公有库商品已移入 RSDP 回收站，共享目录剩余 307 件。伟豪 Office 私有商品录入待其他开发人员实现。

2026-11-19 [INTEG-002 录入统一回到 RSDP](tasks/INTEG-002-weihao-catalog.md#2026-11-19-录入统一回到-rsdp) 两端本地已切换，Office 连接账号改为目录只读。共享目录 471 件，本厂范围 164 件，公共库开关及商品详情保留。两端构建、Java、Office 模拟回归及隔离双服务合成样表通过。正式样表与公网部署待办。

2026-11-19 [TENANT-001 伟豪账号与工作区](tasks/TENANT-001-workspace-roles.md#2026-11-19-伟豪账号与工作区) Office 支持工厂工作区类型和工厂工作区主号，RSDP 用户管理独立展示企业名称和关联工厂。本地已配置伟豪办公工作区和 RSDP 工厂测试账号，两个测试账号均通过真实登录。商品录入链路切换列入后续阶段。

2026-11-18 [INTEG-002 存量录入来源回填](tasks/INTEG-002-weihao-catalog.md#本地主库存量来源回填) 本地主库 710 条已补来源（471 在售、239 已删除），伟豪 Office 历史录入 164 条，主项目 Excel 546 条。隔离副本演练后写入并回读核对，留下逐条审计，录入来源不授予维护权。

2026-11-18 商品库恢复经销商主号的公共库开关入口，复用工作区账号页的工作区级设置。前端构建及模拟工作流通过。见 [INTEG-002](tasks/INTEG-002-weihao-catalog.md#商品库公共库开关入口)。

2026-11-18 [INTEG-002 伟豪商品接入](tasks/INTEG-002-weihao-catalog.md) 第一轮实施。两端在集成分支接通可信工厂身份、手工确认上架、来源、精确改价、独立上下架及统一 Excel 批次。V29 隔离库结构校验通过；真实双服务使用合成工厂和样表验证。真表、正式租户与生产迁移待验收。

2026-11-19 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 拆分项目报价服务，统一计价规则和出厂价缓存，保留确认事务及接口。Java 299 项、0 失败、3 跳过。临时 PostgreSQL 和模拟商品主档验证了试算、导出、并发确认、回显及明细失败回滚。本轮未重跑前端和真实主号业务验收。

2026-11-19 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 简化 PR #5 的报价存储。主表 `fees_json` 只存费用，删除完整 JSON 及重复费用、统计和小计列。保留历史价格和确认总额，明细以报价 ID 和行号为主键，事务内按项目串行分配版本。同步远程 main 后，Java 297 项、0 失败、3 跳过，前端构建及三项模拟 UI 通过。临时 PostgreSQL 16 验证旧数据迁移、新库建表及真实后端回显、导出与并发确认，商品主档使用模拟服务。真实经销商主号的端到端验收待执行。

2026-11-19 [CAT-008](tasks/CAT-008-shared-catalog-toggle.md) 已恢复并部署测试站商品页公共库开关，仅对经销商主号展示，沿用工作区级后端权限。构建、定向模拟 UI、工作流/冒烟和 7 项公共库权限测试通过；Jenkins 第 8 次自动部署成功，真实 `dealer` 可见且状态正确，管理员不显示。线上验证未更改工作区开关，写入由模拟回归覆盖。

2026-11-19 [DEPLOY-007](tasks/DEPLOY-007-catalog-test-web.md) 已补齐 RSDP 测试管理前端并修复首页 404，首页与登录路由返回 200，真实测试账号登录、商品列表和全库接口（185 件）验证通过；仅新增测试前端容器，原有运行容器未重启。本轮不扩大为全部业务验收。

2026-11-19 [SYNC-001](tasks/SYNC-001-main-test-pr-integration.md) PR #5/#6/#7/#8 已整合，远程 `main` 与 `test` 同步至同一整合提交；保留本地未提交修改。前端构建、Java（294 通过、3 跳过）和报价/推荐/家具选择/工作流/冒烟/楼层六项模拟 UI 通过。测试站按既有流水线自动发布；本轮分支交付不等于真实业务验收或正式部署。
2026-11-19 [LAYOUT-005](tasks/LAYOUT-005-custom-and-manual-modules.md#2026-11-19-产品选型直接摆放) 产品选型图例移除“自动 / 逐件”按钮，支持点击后跟随指针摆放及拖拽到画布落位；复用既有校验/撤销/确认失效，替换家具改为显式操作，顶部自动布局保留当前图例与自定义模块入口。前端构建、直接摆放/拖拽及显式替换/推荐两项 UI 专项通过；本机 Edge、全部 API 模拟。按用户要求未批量修改其他旧按钮测试脚本，未执行全量 UI 或真实业务保存验收。

2026-11-18 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 报价费用与导出增强：固定两项费用改为可命名、增删的多项费用，按顺序随 `snapshot_json.fees` 保存，旧快照仍按原两列恢复。确认报价改为冻结当前草稿并打开居中 Excel 风格预览，右上角下载真实 `.xlsx`，右下角依次为确认、取消；导出与确认共用服务端重算，导出本身不落库。前端校验口径变化、整数数量与费用金额，下载和确认使用同一冻结载荷。验证：Java 288 运行 / 0 失败 / 3 跳过，前端构建、报价专项 UI（含 390px 窄屏）及既有工作流回归通过；UI 均为模拟 API，真实主号页面、真实后端下载及业务验收未执行。

2026-11-18 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 项目报价：经销商主号专属入口（侧栏「商品报价」）。试算按楼层 → 空间 → 商品汇总画布与清单，支持「出厂价×系数」与「出厂价÷(1−毛利率)」；出厂价按变体取自主项目详情并缓存 120 秒，缺价行单列且不计入合计。页面支持商品图、手填数量与成交单价、可选的服务费与物流搬运安装费，底部固定商品报价合计并支持「确认报价」两步落库。新增 `office_quotation`（项目名称快照、版本、状态、金额、`snapshot_json`）与 `office_quotation_line`，单项目仅一条 CONFIRMED，新确认把旧版置 SUPERSEDED，写入与 `QUOTATION_CONFIRMED` 审计同事务；服务端重算金额并校验数量/费用/口径/楼层归属。验证：Java 285 运行 / 0 失败 / 3 跳过，前端构建通过，临时实例实测确认 485.00+100+50=635.00、第二版取代第一版、latest 回显与审计记录正常；匿名 401、管理员 403。测试数据已清理。经销商主号真实浏览器验收、底线拦截与变更失效联动未执行。

2026-11-18 [DEPLOY-006](tasks/DEPLOY-006-test-auto-deploy.md) PR #2/#3/#4 已合入 `test`。Jenkins 测试任务每分钟检测新提交，自动测试、构建和部署；第 4 次 SCM 自动发布 `714b2e9628a8` 成功，测试站五个容器健康，真实登录、工作台和侧栏拖拽验证通过。主分支和正式服务未发布。预算等已知问题、旧空间复核专项失败及验证边界见任务记录。

2026-11-19 布局选品画布与空间核对共用空格左拖、中键平移，工具栏补充拖动快捷键和「恢复」。普通左拖移动家具，单按空格旋转，家具拖动可撤销和恢复。前端构建及家具多选、逐件添加、预览拖动、冒烟和工作流 UI 模拟回归通过，本地前端已更新。见 [LAYOUT-008](tasks/LAYOUT-008-multi-furniture-selection.md#2026-11-19-布局选品画布平移)。

2026-11-19 [GEOM-007](tasks/GEOM-007-free-contour-transform.md#2026-11-19-撤销与恢复) 空间画布在撤销旁新增恢复，支持连续恢复，新的画布编辑清除旧恢复记录。前端构建、Chrome 和 Edge 模拟冒烟及模拟工作流通过。本地前端已更新。

2026-11-19 [GEOM-007](tasks/GEOM-007-free-contour-transform.md#2026-11-19-画布右键与浏览器手势) 空间画布移除右键平移，画布内外均保留浏览器默认右键行为。点击画布后可按空格左拖，也可用中键平移。各工具名称下方显示对应快捷操作，窄屏换行。前端构建和 Chrome、Edge 模拟冒烟通过，工具栏排版在 1440、660 和 390 像素宽度核对。旧空间复核专项受空项目模拟阻塞。本地前端已更新。

2026-11-19 [伟豪目录与主分支报价合流](tasks/INTEG-002-weihao-catalog.md#主分支合流) 保留工厂工作区、公共库只读权限、项目报价、主色筛选和工作台导航。合并后的前端构建、报价、推荐、选品、工作流、冒烟及楼层模拟回归通过。

2026-11-19 [录入审核修复](tasks/INTEG-002-weihao-catalog.md#录入审核修复) 清理两端旧 Office 写实现和转发依赖，保留商品只读、旧页面跳转和导入历史。RSDP 收紧单条录入校验及 Excel 确认版本。两端构建和 Java 测试通过，Office 模拟工作流与冒烟通过。

2026-11-19 [公有库和伟豪私有商品边界](tasks/INTEG-002-weihao-catalog.md#公有库和伟豪私有商品边界) 本机 28 个旧写入请求均被拒绝。164 件旧 B001 公有库商品已移入 RSDP 回收站，共享目录剩余 307 件。伟豪 Office 私有商品录入待其他开发人员实现。

2026-11-19 [INTEG-002 录入统一回到 RSDP](tasks/INTEG-002-weihao-catalog.md#2026-11-19-录入统一回到-rsdp) 两端本地已切换，Office 连接账号改为目录只读。共享目录 471 件，本厂范围 164 件，公共库开关及商品详情保留。两端构建、Java、Office 模拟回归及隔离双服务合成样表通过。正式样表与公网部署待办。

2026-11-19 [TENANT-001 伟豪账号与工作区](tasks/TENANT-001-workspace-roles.md#2026-11-19-伟豪账号与工作区) Office 支持工厂工作区类型和工厂工作区主号，RSDP 用户管理独立展示企业名称和关联工厂。本地已配置伟豪办公工作区和 RSDP 工厂测试账号，两个测试账号均通过真实登录。商品录入链路切换列入后续阶段。

2026-11-18 [INTEG-002 存量录入来源回填](tasks/INTEG-002-weihao-catalog.md#本地主库存量来源回填) 本地主库 710 条已补来源（471 在售、239 已删除），伟豪 Office 历史录入 164 条，主项目 Excel 546 条。隔离副本演练后写入并回读核对，留下逐条审计，录入来源不授予维护权。

2026-11-18 商品库恢复经销商主号的公共库开关入口，复用工作区账号页的工作区级设置。前端构建及模拟工作流通过。见 [INTEG-002](tasks/INTEG-002-weihao-catalog.md#商品库公共库开关入口)。

2026-11-18 [INTEG-002 伟豪商品接入](tasks/INTEG-002-weihao-catalog.md) 第一轮实施。两端在集成分支接通可信工厂身份、手工确认上架、来源、精确改价、独立上下架及统一 Excel 批次。V29 隔离库结构校验通过；真实双服务使用合成工厂和样表验证。真表、正式租户与生产迁移待验收。

2026-11-19 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 拆分项目报价服务，统一计价规则和出厂价缓存，保留确认事务及接口。Java 299 项、0 失败、3 跳过。临时 PostgreSQL 和模拟商品主档验证了试算、导出、并发确认、回显及明细失败回滚。本轮未重跑前端和真实主号业务验收。

2026-11-19 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 简化 PR #5 的报价存储。主表 `fees_json` 只存费用，删除完整 JSON 及重复费用、统计和小计列。保留历史价格和确认总额，明细以报价 ID 和行号为主键，事务内按项目串行分配版本。同步远程 main 后，Java 297 项、0 失败、3 跳过，前端构建及三项模拟 UI 通过。临时 PostgreSQL 16 验证旧数据迁移、新库建表及真实后端回显、导出与并发确认，商品主档使用模拟服务。真实经销商主号的端到端验收待执行。

2026-11-19 [SYNC-001](tasks/SYNC-001-main-test-pr-integration.md) PR #5/#6/#7/#8 已整合，远程 `main` 与 `test` 同步至同一整合提交；保留本地未提交修改。前端构建、Java（294 通过、3 跳过）和报价/推荐/家具选择/工作流/冒烟/楼层六项模拟 UI 通过。测试站按既有流水线自动发布；本轮分支交付不等于真实业务验收或正式部署。

2026-11-18 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 报价费用与导出增强：固定两项费用改为可命名、增删的多项费用，按顺序随 `snapshot_json.fees` 保存，旧快照仍按原两列恢复。确认报价改为冻结当前草稿并打开居中 Excel 风格预览，右上角下载真实 `.xlsx`，右下角依次为确认、取消；导出与确认共用服务端重算，导出本身不落库。前端校验口径变化、整数数量与费用金额，下载和确认使用同一冻结载荷。验证：Java 288 运行 / 0 失败 / 3 跳过，前端构建、报价专项 UI（含 390px 窄屏）及既有工作流回归通过；UI 均为模拟 API，真实主号页面、真实后端下载及业务验收未执行。

2026-11-18 [QUOTE-001](tasks/QUOTE-001-project-quotation.md) 项目报价：经销商主号专属入口（侧栏「商品报价」）。试算按楼层 → 空间 → 商品汇总画布与清单，支持「出厂价×系数」与「出厂价÷(1−毛利率)」；出厂价按变体取自主项目详情并缓存 120 秒，缺价行单列且不计入合计。页面支持商品图、手填数量与成交单价、可选的服务费与物流搬运安装费，底部固定商品报价合计并支持「确认报价」两步落库。新增 `office_quotation`（项目名称快照、版本、状态、金额、`snapshot_json`）与 `office_quotation_line`，单项目仅一条 CONFIRMED，新确认把旧版置 SUPERSEDED，写入与 `QUOTATION_CONFIRMED` 审计同事务；服务端重算金额并校验数量/费用/口径/楼层归属。验证：Java 285 运行 / 0 失败 / 3 跳过，前端构建通过，临时实例实测确认 485.00+100+50=635.00、第二版取代第一版、latest 回显与审计记录正常；匿名 401、管理员 403。测试数据已清理。经销商主号真实浏览器验收、底线拦截与变更失效联动未执行。

2026-11-18 [DEPLOY-006](tasks/DEPLOY-006-test-auto-deploy.md) PR #2/#3/#4 已合入 `test`。Jenkins 测试任务每分钟检测新提交，自动测试、构建和部署；第 4 次 SCM 自动发布 `714b2e9628a8` 成功，测试站五个容器健康，真实登录、工作台和侧栏拖拽验证通过。主分支和正式服务未发布。预算等已知问题、旧空间复核专项失败及验证边界见任务记录。

2026-11-18 [WORKSPACE-003](tasks/WORKSPACE-003-project-floors.md#2026-11-18-从商品资源返回楼层) 修复从商品库点击楼层后仍停留在商品库的问题，空楼层进入上传页，已有空间的楼层进入总览，重复点击当前楼层也生效。前端构建、四项模拟 UI 通过，本地 3001 已更新，真实负责人会话导航核验通过。

2026-11-17 [TENANT-001](tasks/TENANT-001-workspace-roles.md#2026-11-17-经销商创建项目) 创建项目限经销商主号；普通账号无项目时由项目栏进入「请联系经销商」提示。启动及账号初始化不再自动建项目。隔离数据库验证空库和账号权限通过，前端构建、四项模拟 UI、Java（280 通过、3 跳过）通过。未部署。

2026-11-17 [TENANT-002](tasks/TENANT-002-project-ownership-session-isolation.md#2026-11-17-图纸识别按楼层权限执行) 识别与画布统一按当前楼层校验项目访问权限。前端构建及三项模拟 UI 通过，Java 278 通过、3 跳过，独立本地后端验证负责人 PNG 后台识别权限，模型响应为模拟。未部署。

2026-11-18 [LAYOUT-044](tasks/LAYOUT-044-recommendation-panel-height-fallback.md) 款式推荐面板矮视口滚动兜底：商品列表保底 160px，空间信息与筛选区包入兜底滚动层，结算条钉底；高度充足时与原布局一致，小屏或浏览器放大时所有内容可达。档位按钮改单行短标签。构建、推荐/工作流/家具选择模拟回归通过。未部署。

2026-11-18 [RECOMMEND-003](tasks/RECOMMEND-003-module-color-family-filter.md) 款式推荐新增 RSPU 主色透出、深/浅/未分类与具体主色筛选、主色单一分组及颜色/商品名规范化搜索；颜色位于尺寸过滤之后，不触发新推荐请求，不改匹配内核、主项目或数据库。Java 279 项（0 失败、3 跳过）、前端构建、推荐/家具选择/多选 UI mock 和差异检查通过；截图已查看。已编码待真实业务验收，未部署、未提交。

2026-11-17 [CAT-007](tasks/CAT-007-publish-on-entry.md) 清理商品审核残留。手工保存和批量确认由 RSDP 主库直接创建在售新商品，覆盖更新沿用商品当前上下架状态。旧审核地址跳转到商品库，商品详情只显示在售状态。前端构建、三项模拟 UI、Java（275 通过、3 跳过）和本机真实商品接口只读核对通过，新商品实写待验证。

2026-11-17 商品图片代理修复同步至主分支：Office 重新发送二进制响应时只保留适用的内容和缓存头，避免重复发送分块传输头。Java 回归执行 278 项、0 失败、0 错误、3 跳过；本地真实浏览器验证两张商品图片和原图切换，图片接口返回 200 且字节与 RSDP 原图一致。

2026-11-17 [TENANT-001](tasks/TENANT-001-workspace-roles.md#2026-11-17-账号和项目角色称呼) 前端顶栏按所选项目显示负责人和协作者，未加入项目的普通账号显示「设计师」。构建、账号隔离和工作流模拟回归通过，五个本地测试账号的真实顶栏显示已验证。

2026-11-17 [DEPLOY-005](tasks/DEPLOY-005-test-environment.md#2026-11-17-商品图片代理返回-502) 测试站图片代理修复重复传输头导致的 502。Java 回归通过，`test` 分支测试环境部署后实测两张图片的字节一致和浏览器正常切换。

2026-11-17 [DEPLOY-005](tasks/DEPLOY-005-test-environment.md) 独立 Office 测试部署与测试商品源：Jenkins `rsdp-office-test` 第 3 次发布成功，测试 Office 和 RSDP 分别使用 `office_test` 与 `rsdp_test`。公网 HTTPS 真实验证登录、示例项目和测试商品，本机运行的 Office 也通过测试商品源读取三件样品及其规格。正式服务保持原运行实例。

2026-11-17 [AUTH-001](tasks/AUTH-001-user-login.md#2026-11-17-本地测试账号初始化) 增加本地开发 SQL 种子。一次执行创建测试账号、工作区和示例项目，库内无系统管理员时创建一个，随机密码仅在新建时输出。独立 PostgreSQL 16 验证账号关系、重复及并发执行、已有管理员和冲突回滚，Java 密码校验通过。本机开发库执行后新增四个测试账号，保留现有管理员，四个账号均通过真实浏览器登录、项目访问及退出验证。

2026-11-17 [AUTH-001](tasks/AUTH-001-user-login.md#2026-11-17-首次访问登录页修复) 首次访问登录页：应用外壳按 Vue Router 当前路由挂载登录页，修复地址已跳转但仍渲染工作区的问题；前端默认认证，顶栏显示真实会话身份。无 Cookie 浏览器访问本地首页、画布、商品库，真实后端返回 401 后均显示登录表单且未请求工作区 API。构建、账号隔离、工作流和冒烟模拟回归通过。未部署公网。

2026-11-16 [RECOMMEND-002 品类相关性](tasks/RECOMMEND-002-module-size-matching.md) 款式推荐结合主库分类、名称、六维标签和尺寸排序，服务端应用时复核。Java 275 通过、3 跳过，前端构建及三项 UI mock 通过。本地主库只读重放中，截图尺寸的 37 个旧候选过滤为 0；1400 × 900 mm 对照获得 3 个茶几规格。

2026-11-16 [RECOMMEND-002 画布点选联动](tasks/RECOMMEND-002-module-size-matching.md) 款式推荐按画布中选中的家具实例匹配，并支持侧栏反向高亮。默认单件应用，可主动同步同规格家具。前端构建及五项 UI mock 通过。

2026-11-16 [LAYOUT-005 放置操作和家具图例](tasks/LAYOUT-005-custom-and-manual-modules.md) 逐件放置支持画布顶部按钮、右键和 Esc 退出，空格旋转。九种桌型增加单桌预设，六种座椅使用各自的二维线稿，含新增总裁椅。前端构建、白模及排布规则测试、五项 UI mock 通过。

2026-11-16 [LAYOUT-043 家具尺寸入口](tasks/LAYOUT-043-reference-and-mixed-layout.md) 画布点已排家具直接进入产品选型详情，调整旋转家具尺寸时保留实际占地锚点。UI mock 验证已确认排版的贴墙柜缩小、越界拒绝和确认失效。

2026-11-16 [LAYOUT-043 直接应用参考方案](tasks/LAYOUT-043-reference-and-mixed-layout.md) 在原图编辑中一次提交当前家具摆位，保留精确坐标和朝向；失败保留整组编辑。前端构建、组合算法及两项 UI mock 通过。

2026-11-16 [LAYOUT-043 画布操作复用](tasks/LAYOUT-043-reference-and-mixed-layout.md) 原图参考家具接入共用拖动、吸附、放置预览和旋转／删除入口。前端构建、两项算法及两项 UI mock 通过。

2026-11-16 [LAYOUT-043 交互调整](tasks/LAYOUT-043-reference-and-mixed-layout.md) 将原图参考移入布局画布与侧栏，识别结果复用产品选型的预设图例，支持点选、拖动和点放补录。前端构建、两组算法与两项 UI mock 通过，未重跑真实模型。

2026-11-16 [LAYOUT-043](tasks/LAYOUT-043-reference-and-mixed-layout.md) 原图参考与组合布局：新增上传图纸原位参考候选，可识别预填、人工核对和框选；组合以房型、朝向、功能分区和通路比较候选，统一工位计数和净距校验。前端构建、两组算法、五项 UI mock 及 Java（272 通过、3 跳过）通过。真实模型与图纸业务验收待执行。

2026-11-15 [LAYOUT-042](tasks/LAYOUT-042-apply-edited-preview.md) 手动预览应用修复：单模块原“应用”会重新求解再按临时 ID 回填位置，现与组合布局统一为直接提交当前 `LayoutPreview` 快照，不再重排；提交前检查 sourceKey、临时 ID 唯一性和最终硬约束，成功后退出预览并使确认失效。新增手动调整提示、未应用预览确认拦截；修复首次单选品类时子面板未挂载导致预览未开启。删除 `applyMixedLayoutProposal` 及旧候选索引/位置覆盖参数，共用替换自动组、清单扣减和确认失效逻辑。验证：最终 `pnpm build`、`test:layout-planning`、`test:mixed-layout`、`e2e:preview-drag`（空空间/已有排版/刷新/组合）、`e2e:layout-planning`、`e2e:auto-layout`、`e2e:module-selection`、`e2e:module-recommendations`、`git diff --check` 通过；UI 均为模拟 API，未操作真实画布，真实业务复核待执行。未提交、未部署。

2026-11-14 公共库开关收口为工作区级单开关（按用户定稿：只有经销商主号能设置是否可看公共库，其下负责人/协作者等成员完全跟随、无个人开关）：移除 SHARED-001/002 的用户级「自选不看」层——`SharedCatalogService` 判定改为仅查工作区开关（无工作区账号/认证关闭仍默认全库），删除 `setUserHideSharedCatalog` 与 `PUT /api/v1/office/workspace/shared-catalog/me` 端点，`SharedCatalogStatus` 去掉 `userHides`（现 {workspaceEnabled, dealer, effectiveVisible}）；`OfficeUser.hideSharedCatalog` 字段与 `office_user.hide_shared_catalog` 列经迁移 `20261114_drop_user_shared_catalog_toggle.sql` 下线（已在 SchemaInitializer 登记）。前端：商品库页成员个人开关移除（仅保留「公共库已被工作区主号关闭」被动提示），工作区账号页主号开关保留并更新文案（成员跟随设置），`useOfficeApi` 删 `setUserHideSharedCatalog`，e2e-workflows mock 同步。验证：`mvn test` 272 运行/0 失败/3 跳过（SharedCatalogServiceTest 改写为单开关口径 7 例）、`pnpm build` 通过；8082 重启后实测 admin 状态接口/商品列表正常、`/shared-catalog/me` 返回 404、开发库列已删。未提交。

2026-11-14 [INTEG-001](tasks/INTEG-001-product-master-integration.md) 工厂可见性体系一期落地（rsdp 侧，方案 C：office 工厂身份不拆分、继续看全库）：rsdp `3b68ca3`——V28 迁移（owner_type/owner_factory_code 归属回填、厂级公共库开关、factory_catalog_grant/block 两表，双路径校验零差异）；`CatalogVisibilityService` 收口"自家已报价∪整批放行∪开关ON全量−黑名单（不遮蔽自家已报价）"并接入列表/详情，替换旧能力覆盖自动隐藏口径；上下架/元数据改按 owner 判定（谁录入谁负责），三处建档打标；`FactoryCatalogController` 开关/放行/黑名单接口（工厂管理员仅本厂）；SecurityConfig 修复 DELETE 误落平台专属 factory:delete。验证：rsdp `mvn test` 2261/0/0/0；真实链路三工厂正反用例全过（167→拉黑剩12→开关关=0→放行=155→黑名单优先=0→详情404→越权400→维护权400/200）；office 回归商品库 167 全量可见。未覆盖：导出/AI 匹配读取入口接入、product-feed、office 代理/投影（均列入文档待办）。详见 [INTEG-001](tasks/INTEG-001-product-master-integration.md) 验证记录。

2026-11-14 录入端端到端打通（office→主项目转发链路激活与两处纠错）：SHARED-003 代码已具备但运行环境未就位——主项目 8081 未启动、开发库无 rsdp-office 服务账号（此前记录"已建"但实际缺失）、office `.env` 未配 `RSDP_MAIN_*`、8082 跑着 11-09 的旧进程。本次落地：①主项目开发库建工厂 A034 + 服务账号 rsdp-office（FACTORY_ADMIN + 绑定 A034 + view_full_catalog，bcrypt 密码 `rsdp-office-dev-2026!` 仅存 office `.env`）+ 能力等级声明 A(主)/B（office 默认按 B 级录入，未声明会被主项目拦截）；②office `.env` 增 `RSDP_MAIN_BASE_URL/USERNAME/PASSWORD`；③主项目 `seed_dev_data.sql` 固化上述账号/工厂/能力（幂等，`make seed-dev` 可重建；rsdp 仓库未提交）。**两处转发纠错**：手工录入同 externalCode 重复提交会重复建档——`createManualEntry` 改走 `forwardRow` 更新路径（查 externalCode→更新基础字段+匹配/补变体+补报价，响应带 `updated` 标记）；更新路径补报价撞主项目"同厂同变体同供应配置"唯一约束报 400——`MainProductEntryGateway.addQuote` 捕获后回退查本厂既有 RSKU 并 PUT 出厂价更新。新增 `ProductImportManualEntryTest`/`MainProductEntryGatewayTest` 各 2 例。验证：`mvn test` 268 运行/0 失败/3 跳过；真实链路实测（8082→8081）：手工录入「联调验证-会议桌」→主库落 RSPU（OF-TBD-0001，归属 A034、出厂价 AES 密文、毫米尺寸）→office 列表/详情回读一致；同码重交（零售价 2680→2980、出厂价 1280→1480）→不重复建档、字段更新、变体按名匹配不增；联调产生的重复测试档已清理（主库该码仅剩 1 条）。改动为纯后端，未跑前端构建/e2e。另发现主项目种子既有缺陷（与本改动无关）：`seed_dev_data.sql` 演示 RSKU 段未提供 `supplier_configuration_key`（现为 NOT NULL），重跑种子到该段报错，其前的服务账号段不受影响。office admin 开发库密码重置为 `.env` 引导值（原哈希与引导值不符）。未提交。

2026-11-14 [INTEG-001](tasks/INTEG-001-product-master-integration.md) 商品主档统一方案定稿（跨 rsdp/rsdp-office，待实施）：经多轮架构讨论确定——商品主档唯一归 rsdp（含 pgvector/六维/字典体系，字典不够走扩展），office 删除商品写路径、录入页代理 rsdp 管线、商品表降级只读投影；工厂上传产品一律入公共库，`owner_factory_id` 为归属标记；工厂可见性 = 自家必见 + 公共库开关 + 整批放行（工厂×工厂）− 黑名单（最高优先）；上下架谁录入谁负责、后端强制；经销商（office 工作区）一期看全量公共池；存量为测试数据不迁移。已排除微服务合并与共库共表路线（依据两仓库实际度量与约束冲突）。字段级权限/竞品屏蔽/M07 报价/SSO 列二期。文档放本仓库，rsdp 侧实施记录按其规范另行登记。未开始编码。
2026-11-14 [LAYOUT-041](tasks/LAYOUT-041-recommendation-list-scroll.md) 推荐列表内部滚动修复：`DesignSidebar` 根节点基础 `flex-none` 与嵌入 `flex-1` 冲突，最终 `flex:0 0 auto` 使 146 个候选把列表撑至 23530px，外层裁切而列表无滚动距离。调整为仅非嵌入/折叠分支 flex-none，嵌入及候选滚动区补 min-h-0。`pnpm build`、`e2e:module-recommendations`（新增 30 候选滚动断言及既有推荐全链路）、`e2e:workflows`、MOCK 冒烟通过；真实 designer1 会话验证列表 clientHeight=100/scrollHeight=23530，scrollTop=500 后滚轮增至 900。测试 PUT 拦截未改真实画布，未提交、未部署生产。

2026-11-14 [SHARED-004](tasks/SHARED-004-main-variant-dimension-normalization.md) 主项目变体尺寸归一化与批量拉取稳定性：修复款式推荐将 263 个有效变体全部误判为缺尺寸的问题。根因为主项目真实尺寸 JSON 使用 `w/d/h`，而 gateway 复用解析器仅识别 `widthMm/depthMm` 或 `widthCm/depthCm`；现按主项目契约归一短键（含缺省 unit 旧记录），厘米换算、未知单位拒绝、既有长键优先，不根据名称或 sizeText 猜测。针对约 253 个产品同时请求导致 `Connection refused` 的后续问题，变体拉取以信号量限制每批最多 8 并发（其余排队、全部读取，不截断目录），幂等 GET 的瞬时网络错误按 100/200ms 退避最多重试两次；401 仍只重登一次，业务错误不重试，持续失败明确报错。新增 RsdpClientTest 与并发实测，专项 7 项通过，Java 全量 269 运行/0 失败/3 跳过。已重启本地 8082，连续三轮真实 API 均为 263 变体/261 可靠尺寸/146 候选，仅原缺尺寸 2 个排除；新进程未再出现连接拒绝。未改商品/画布/购物车，未提交、未部署生产。

2026-11-14 [TENANT-002](tasks/TENANT-002-project-ownership-session-isolation.md) 历史项目归属与账号工作区隔离：数据库和 Edge 草稿已分别备份至 `output/backups/`；旧 `OFFICE-PROJECT-001` 保留项目/楼层 ID 和 1289 条画布修订，补录归属「示例经销商」，`dealer1` 为负责人、`designer1` 为协作者，管理员不增加项目绕过权限。前端移除空列表/请求失败时自动生成“默认办公项目”的兜底，新增统一加载/空项目/错误状态；无真实楼层不调用项目画布。登录与退出在重置 Pinia 后按 Nuxt baseURL 完整跳转，项目选择、画布、识别任务、效果图待提交参数和 IndexedDB 原图记录按会话用户+楼层隔离，项目/画布异步响应校验用户作用域；旧默认草稿仅负责人迁移一次，旧原图按授权楼层复制到用户记录键。验证：最终 `pnpm build`、`pnpm e2e:workspace-isolation`（空项目/失败/创建/多账号切换/旧草稿迁移/过期响应）、`pnpm e2e:project-floors`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 通过；Java 264 运行/0 失败/3 跳过。真实 API 验证 dealer1/designer1 画布 200、admin 403；真实 dealer 会话+备份浏览器副本迁移 10 空间/修订 1179 成功（PUT 拦截，未做真实保存验收）。临时会话和预览已清理；未提交，其他环境归属补录与正式业务验收待执行。

2026-11-12 [SHARED-003] 商品写路径纠错：office 保留完整录入体验、数据转发主库。按用户纠正——office 是交付客户的独立产品，客户必须在 office 内完成自己的商品录入/导入（此前 SHARED-001/002 误将写路径整体下线并外跳主项目）。更正：恢复 import.vue/manual.vue/import-records.vue 与导入解析管线（解析/清洗/预览保持本地内存处理）；`ProductImportService` 重写为转发实现——确认后逐行调用主项目 `POST /api/v1/products/factory-entry`（multipart：录入 JSON + 图片字节，内嵌图从本地 uploads 读取转发），更新模式经 externalCode 精确查找（主项目新增列表筛选参数）→ PUT 基础字段 + 缺变体补建 + 补报价；`MainProductEntryGateway` 封装转发（默认品类 OF/风格 TBD/等级 B 可配），`RsdpClient` 增加 postJson/putJson/postMultipart 与 401 重登重试；材质码缺失时用材质原文向主项目字典二次归一（主项目材质字典补 MESH 网布/FABRIC 布艺/PLASTIC 塑料）；office 商品审核流不恢复（主库无此概念，导入即上架）。主项目侧仅需重启 8081 使 externalCode 生效。验证：`mvn test` 264 运行/0 失败/3 跳过、`pnpm build`、`pnpm e2e:workflows`（导入全流程原断言恢复 + shared-catalog mock）、`MOCK_API=1 pnpm e2e:smoke` 通过；双端实测（8083→8081）：office 手工录入「验证用-洽谈椅」→ 主库落 RSPU（OF-TBD-0001，created_by=服务账号）+ 本厂 RSKU（AES 密文出厂价）→ office 详情回读全部字段一致。未提交。

2026-11-12 [SHARED-001/002] 商品数据统一接入 RSDP 主项目（单一数据源共享）：按用户定稿"主库唯一存放地，office 以经销商身份读取，公共库看不看两级开关"。**后端**：新增 `RsdpClient`（主项目登录 Cookie 缓存 + 401 自动重登，含二进制 GET 供图片代理）、`RsdpCatalogGateway`（主项目响应映射 office 既有 DTO；排版选品目录虚拟线程并发拉变体 + 30s 缓存）；商品列表/详情/字典/排版选品全部切换主项目数据源；`RsdpMainProperties`（`rsdp.main.base-url/username/password`，`.env` 注入）；图片代理 `GET /api/v1/images/{imageId}` 转发主项目（免登录图源）。**两级公共库开关**：`office_workspace.shared_catalog_enabled`（经销商主号控制，全工作区的门）与 `office_user.hide_shared_catalog`（成员自选不看，仅工作区开启时生效），判定取"与"、按请求实时查库即时生效；`SharedCatalogService.resolveViewMode()` 决定调主项目 `viewMode=full/own`；接口 `GET/PUT /api/v1/office/workspace/shared-catalog`（主号）与 `PUT .../shared-catalog/me`（成员）；无工作区账号（管理员/内部账号）默认全库。**写路径收口**：商品导入/手工录入/编辑/删除/审核全部下线——`ProductImportController` 精简为只读（列表+详情），导入管线（ProductImportService/AuditService/RspuCodeService/DictAliasService/DataCleansingService/EmbeddedImageStore/WorkbookImportSource 等约 20 个类）与本地商品拷贝实体（RspuMaster/RspuVariant/RspuStyle/RspuScene/FactoryProductPrice/FactoryMaster/CategoryDict/SixDimSchema）整体删除；迁移 `20261112_drop_local_product_copies.sql` 先摘 image_assets 外键再删 8 张拷贝表（迁移前已 pg_dump 备份 office 库至 output/）；image_assets 保留（office 自有图纸登记）；效果图商品参考图 `RenderProductReferences` 改走网关详情 + 仅允许主项目图片地址 HTTP 拉取（外部 URL 拒绝的安全测试保留）。**前端**：商品库/详情只读化（去批量删除/编辑/删除）；「批量导入（主项目）」外跳 `rsdpMainWebUrl`（`NUXT_PUBLIC_RSDP_MAIN_WEB_URL` 可配）+ 导入页改迁移指引；商品库页用户级「公共库」开关 + 工作区关闭提示；工作区账号页主号开关；删除 audit/manual/import-records 页与导入历史组件、精简 useOfficeApi 与类型。**主项目侧零代码**：仅需预置供应商服务账号（工厂管理员 + 关联工厂码 + view_full_catalog=true，开发库已建 rsdp-office/A034）。验证：`mvn clean test` 246 运行/0 失败/3 跳过（新增 RsdpCatalogGatewayTest 2 项、SharedCatalogServiceTest 7 项，适配 OfficeService/RenderProductReferences 构造，固化 OfficeSpaceReviewServiceTest 时钟敏感排序）、`pnpm build`、`pnpm e2e:workflows`（导入流程段改写为跳转页断言并补 shared-catalog mock）、`MOCK_API=1 pnpm e2e:smoke` 通过；双端真实联调（8082→8081）：列表/详情（含本厂出厂价解密）/字典/选品 99 变体/图片代理/商品库页图片渲染全部实测通过。未提交。

2026-11-06 [FLOW-004](tasks/FLOW-004-review-gate-and-batch-confirm.md) 空间复核确认门禁与一键复核（按用户定稿：识别后必须确认复核才能进入家具排版、重叠允许确认、门禁只挡排版）：新增 `POST /floors/{floorId}/spaces/review-confirm-all`（同事务逐签、已确认幂等跳过、不满足条件逐个返回原因、有新增才追加一个修订）；服务端 `saveCanvas` 总览→排版进入转换强制 `requireSpacesReviewConfirmed`（凭据经服务端维护后判定，伪造无效；排版内继续保存不受阻，读取已存排版稿凭据失效降级总览）；前端 `layoutEntryBlocker` 统一约束页脚按钮/URL 直达/刷新恢复/store 入口；「一键复核（N）」与「生成/查看空间模板」放在右栏识别空间列表下方（左模板右复核），确认后 toast 汇总失败原因；空间徽标统一为单一口径（需修正/待复核/可用/复核失效），重叠与继承修正降级为卡片提示行，页脚统计改「N 待复核」。生成空间模板不受门禁（模板/排版阻塞条件拆分）。模板对话框支持点击空间（列表行/平面色块）冒出「定位到画布编辑」气泡：点气泡回画布选中并居中放大到该空间，整层其他空间保持可见（仅限空间仍在当前设计稿时），点其他空间换目标、点空白收起。FLOW-002 提示口径标记已取代。验证：`mvn test` 261 运行/0 失败/3 跳过（新增 6 项批量确认/门禁用例）、`pnpm build`、`pnpm e2e:space-review`（新增门禁/一键复核/徽标统一断言）、24 个涉及排版入口的 e2e 全部适配通过（含 smoke/workflows、templates 定位断言与既有失败修复：缺 auth mock、刷新后未重选模块、便签改名、座椅净空降级旧断言、模板面板旧选择器等）、`git diff --check` 通过；真实数据库链路与真实识别图纸业务复核未验收。未提交。

2026-11-06 [TENANT-001](tasks/TENANT-001-workspace-roles.md) 工作区与经销商角色权限体系（一期最小闭环）：新增 `office_workspace`（owner_user_id 唯一，一主号一工作区）、`office_audit_log` 迁移；`office_user` 增 `workspace_id`/`source`（DEALER_STAFF/FACTORY_SALES，一期不鉴权），`role` 增第三档 `DEALER`；`office_design_project.workspace_id` 使项目唯一归属工作区（旧项目为空保持 PROJECT-004 判定）。`OfficeProjectAccessService` 扩展：项目有工作区时须「成员且同工作区」或「该工作区主号」（主号可读并管理成员以指定负责人），跨工作区成员写入拒绝+读取拦截；创建项目取当前账号工作区，无工作区账号不能建项目；assignable 限定本工作区账号池。管理员 `GET/POST /admin/workspaces` 建工作区+主号（单事务）；经销商主号 `/workspace/me|users` 开户（仅 USER）；成员替换/开户/建工作区写审计（同事务），成员移出按请求实时查库即时生效；拥有工作区的主号拒绝删除，停用沿用会话失效。按用户当日补充修订：**系统管理员唯一**——`/admin/users` 只能创建设计师（USER）账号，停用/重置/删除只作用于 USER/DEALER，任何 ADMIN 目标一律拒绝（原"不能停自己/至少保留一位管理员"兜底移除）；界面 USER 改称「设计师」。前端：`/users` 页增经销商工作区创建/列表、管理员行不提供操作；新增 `/workspace/users` 主号开户页，侧栏「经销商工作区」入口，顶栏徽标同步。厂家业务员=source 标记的普通账号，字段级权限/竞品屏蔽列二期（确认书 M06）。验证：`mvn test` 255 运行/0 失败/3 跳过（新增 OfficeWorkspaceServiceTest 5 项，扩 Access/Project/UserAdmin 测试并覆盖唯一管理员规则）、`pnpm build`、`MOCK_API=1 pnpm e2e:smoke`、`pnpm e2e:workflows`（自建 3001 生产预览）、`git diff --check` 通过；真实数据库迁移执行与认证开启链路联调未跑。未提交。

2026-11-05 [LAYOUT-040](tasks/LAYOUT-040-channel-travel-drag.md) 通道沿走向拖动与端点拖柄：回应"竖向通道应可上下调节、横向应可左右调节"。条带拖动新增走向分量——有限通道（设 startMm/endMm）沿轴整体平移起止窗口（位置不变、不越包围盒、贯通通道走向不响应）；选中后走向两端出现端点拖柄，单端改 startMm/endMm（保持 起<止），拖回边界恢复该端贯通；fromSecondRow 动态语义不冻结，走向分量不参与吸附。纯函数 `channelTravelSpan`/`channelTravelDeltaRange`/`shiftChannelTravel`/`clampChannelTravelEndpoint` 落在 layoutChannels.ts。顺带修复通道专项 e2e 三处既有失稳（7cf5806 面板改版后 warning/info 提示无 UI 出口：5.6 改断言编辑卡提示、步骤 12 疏散联动改单测覆盖+渲染验证、确认阻塞步骤补选模块流程）。验证：`pnpm build`、`test:layout-channels`（新增用例）/`test:layout-planning`、通道专项 e2e（新增步骤 11.5）、`MOCK_API=1` 冒烟（3021 自建服务）通过；真实浏览器目检未执行。未提交。

2026-11-05 L 型屏风卡位侧屏：按用户目检"屏风右边没有"补 `buildLDesk` 翼板外沿侧屏（与背屏围合成 L 形卡位，镜像换侧），8 朝向截图目检通过。构建、白模/模型单测、e2e:white-model/proposal-3d 通过；未提交，详见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md) 追修节。

2026-11-05 3D 白模朝向修复：用户反馈 3D 预览与 2D 排版对不上，定位为家具体积 `rotation.y` 取反错误（y→-z 映射已含镜像，应与墙体同号），90°/270° 的 L 卡位等异形家具在 3D 中镜像反转、配椅跑出桌位。修复后 8 种朝向投影残差收敛为纯抬升位移，e2e:white-model 新增 L90 朝向回归。构建、白模/模型单测、e2e:white-model/proposal-3d 通过，8 朝向对照截图已目检；未提交，详见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md) 追修节。

2026-11-05 [RENDER-007](tasks/RENDER-007-white-model-realtime-quality.md) 3D 白模实时画质增强第一阶段：回应"打开白模就想看到接近效果图、且家具仍可编辑"。程序化木地板纹理（颜色+粗糙度，世界 3600mm 平铺、各向异性）、地板断面分色、PCFSoft 软阴影+暖阳光+冷补光、渐变背景与 CSS 暗角（DOM 层不污染 AI 截图）。只改渲染层，几何/接口/确认规则与全部交互不变；SSAO/后期通道与墙面材质留作第二阶段。构建、白模/模型单测、e2e:white-model/proposal-3d（模拟 API）通过；两轮截图目检，已修正 1800mm 块的平铺条带感。真实浏览器目检待复核，未提交。

2026-11-05 [RENDER-006](tasks/RENDER-006-white-model-guided-render.md) 白模视角引导的 AI 效果图已实现（方案 A）：3D 白模「AI 概念效果图」按钮截取当前视角（隐藏选中叠加物，渲染一帧后 toDataURL）随生成请求提交，后端计费前校验截图（PNG/≤10MB/64–8000px/宽高比≤10:1）、内容哈希纳入截图区分幂等，参考图改为 [白模截图, …商品外观板] 不再提交立体导视图，prompt 与商品提示词适配"视角与布局以截图为准"；快照记录 sourceType/viewUrl，对话框显示截图缩略图并隐藏视角选择，方案页标注白模视角引导。附带修复效果图对话框被全屏白模遮盖的层级问题（z-index 90→95）。Java 240 项、构建、白模/模型单测、e2e:white-model（新增截图提交断言）/render-preview/proposal-3d/workflows(3001)/MOCK 冒烟、git diff --check 通过，均为模拟 API；真实百炼生图目检对比未执行。未提交。

2026-11-03 3D 工位默认桌椅配套：补齐原 2D 职员/主管/高管工位的配椅示意，与桌体同实例点选/移动/旋转/镜像，已有独立椅按最近椅位一对一匹配去重；L 型桌侧翼与椅位按 2D 轮廓对齐。列表仍合并，注明桌椅配套；查看预览不新增持久化家具或真实商品引用。构建、白模/模型测试、设计/方案页 3D 模拟回归、2D 家具模块回归及差异/文档检查通过，16 工位桌椅截图已查看；2D 旧测试补齐登录模拟后通过。未新增真实业务验收，未提交，详见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。

2026-11-03 3D 家具键盘移动：选中实例后方向键按当前视角移动 10mm、Shift 100mm、Alt 1mm，支持长按连续移动和 Ctrl/⌘+Z 撤销。复用 moveFurnitureGroup 的校验/保存/确认失效链路；输入控件、商品弹窗、拖动、只读页及关闭后不移动，面板显示按键说明。构建、模型纯函数、设计/方案页 3D UI 模拟回归及差异/文档链接检查通过，提示截图已查看；未新增真实服务验收，未提交。见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。

2026-11-03 门洞立体效果：贴墙门洞净空由原扇形铰链、宽度和开启侧派生为落地墙洞、门框/门套、开启门扇及把手/合页；门高 2100mm 为悬停标明的示意值，整圈墙仍统一 2800mm。复用 polygon-clipping 扣除门窗立面，支持落地开口及交叠；离墙净空保留原标注，原 2D 避障/确认数据不变。构建、白模/模型测试、设计/方案页 3D UI 模拟回归、差异及文档链接检查通过，俯视/低视角截图已查看；未新增实测字段或真实业务验收，未提交。见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。

2026-11-03 墙高统一追修：移除含窗墙 2800mm/无窗墙 1500mm 的混合高度，整圈墙与柱/井道统一使用 2800mm 示意高度，添加/删除窗不再改变墙高，窗洞与立体窗保留。构建、白模/模型纯函数、设计/方案页 3D UI 模拟回归及差异检查通过；已查看俯视与低视角截图，墙顶连续等高。未新增实测高度或真实服务验收，未提交，见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。

2026-11-03 3D 窗升级为嵌墙立体窗：由 2D 窗线派生贯通墙厚的窗洞，保留窗楣/窗下墙/墙垛，并补齐铝合金框、分格窗扇、透明玻璃、把手及窗台；支持横/竖/斜墙和同墙多窗。此阶段仅含窗墙使用 2800mm 示意高度（已由上条统一墙高修订），窗高 1200mm/窗台高 900mm 仍为渲染估计，悬停明确提示；原窗标注/空间/家具数据不改写。构建、白模与模型纯函数、设计/方案页 3D UI 模拟回归、差异检查通过，场景截图已查看。未新增实测高度字段或真实服务验收；未提交。见 [GEOM-015](tasks/GEOM-015-window-openings.md) 和 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)。

2026-11-03 窗改为沿墙线段标注：绘制、拖动、两端编辑与数值长度共用真实墙段投影，支持横/竖/斜墙；画布/总览显示蓝线，属性只保留长度。继续用 1mm 标注带兼容既有 POLYGON 存储与后端校验，不代表实际窗厚，窗仍不扣面积/不避障。旧矩形按中心线兼容显示，编辑时转换；3D 在后续改为嵌墙立体窗（见上条）。构建、窗与白模纯函数、建筑标注 UI 模拟回归、Java 排版校验专项 23 项及差异检查通过，截图已查看；真实服务验收未新增，详见 [GEOM-015](tasks/GEOM-015-window-openings.md)，本轮未提交。

2026-11-03 职员工位聚合追修：用户反馈同规格仍拆成 15+1 行，移除商品/变体绑定与排版组来源作为拆行条件，改按家具模块和布局规格合并；自定义快照只比较图例形态，名称/目录元数据不拆行。每件的商品选择与场景几何保留，属性仍对应实际选中实例。构建、`e2e:white-model`（一件绑定商品/不同排版来源后仍显示 16 件一行，选中商品属性正确）、`e2e:proposal-3d` 及差异检查通过，均为模拟 API；见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)，本轮未提交。

2026-11-03 3D 家具列表合并职员工位：同一排版中同模块、同规格、同选品的职员桌聚合为一行并显示件数（16 桌显示 1 项·16 件）；旋转/镜像不拆行，其他家具保留逐件展示。3D 实例与稳定 ID 不变，点选组内任一件同步高亮所在列表行，点击该行保持原实例选择。构建、`e2e:white-model`（新增 16 件聚合、选中与数据不变、不同规格/选品拆行）、`e2e:proposal-3d` 和差异检查通过，均为模拟 API，截图已人工查看；见 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md)，本轮未提交。

2026-11-03 [RENDER-004](tasks/RENDER-004-3d-furniture-interaction.md) 3D 家具交互与属性联动：点击/拖动阈值分离（6px），选中家具材质提亮 + 橙色轮廓 + 底部占地标记三层反馈且不写回设计数据；新增 SelectedFurniturePanel（真实业务属性，材质/颜色等无字段明确「暂无数据」，下架提示，未绑定明示）；「替换商品」改走服务端 module-recommendations/module-products 真实链路（原 bindProduct 直接改 productId 的绕过已修复，绑定不再改变布局占地），写回逻辑抽取 `applyModuleProductSelection` 与 2D 款式推荐共用；模块替换/旋转改走 replaceFurnitureModule/rotateFurnitureGroup 带校验链路；3D 拖动提交经 officeFurnitureMoveProblem 硬校验、失败回退；「定位到 2D」联动画布选中；方案页效果图详情改为「3D 交互 / AI 概念图 / 2D 布局」三页签，3D 为内联只读 Viewer（复用同一组件，zoneId/readonly/inline props），空间详情新增不依赖 AI 任务的 3D 入口；P2 建立 GLB 模型注册/缓存/回退层（无真实模型资源），并按用户「只是一个方块/固定色」的反馈两轮升级程序化类别示意模型（procedural.ts：RoundedBoxGeometry 圆角部件、程序化 CanvasTexture 木纹/织物纹理（零外部资源）、seed 逐实例确定性配色微调、椅扶手滚轮/沙发独立坐垫靠垫/柜体拉手/显示器屏幕微光/绿植树冠群等细节，朝向与 2D 线稿一致，占地不超出业务尺寸，材质逐实例创建支持选中 emissive 提亮且取消后恢复固有自发光）+ RoomEnvironment 环境贴图（0.42 防洗白）+ ACES 色调映射 + 平行光 PCF 阴影（three 0.187 已移除 PCFSoftShadowMap）；修复稀疏几何旋转后射线穿缝导致点选丢失——每件家具加覆盖业务占地的不可见命中盒。附带修复：场景重建不再重置相机、设施材质泄漏、GLB 子节点命中归属。构建、test:white-model、新增 test:furniture3d、e2e:white-model（改写）、新增 e2e:proposal-3d、render-preview/module-recommendations/single-space/workflows（3001）/MOCK 冒烟、git diff --check 全部通过；多类别场景渲染截图两轮人工目检（首轮光照过强洗白已修正）；e2e 均为模拟 API；本轮未提交。

2026-11-03 [RENDER-003](tasks/RENDER-003-white-model-preview.md) 3D 白模预览已实现：2D 排版直转可交互白模（three.js），家具可拖动/旋转/替换模块/绑定商品并写回同一份设计几何，障碍与设施标注同场渲染，半高剖切墙保证可读性；AI 效果图入口更名保留。构建、白模单测与专项 UI、render-preview/drawing-entry/single-space 回归通过；space-review 与 templates 在当前 main 既有失败（排版改版遗留），与本改动无关。

2026-11-02 未操作时隐藏组合失败提示：未选功能模块不再求解组合候选、不显示组合预估 0 件和失败区；已选模块的失败原因、建议和档位警告仅在显式生成后显示，输入或约束变化后清理旧结果。构建、排版专项 UI 模拟回归及差异检查通过；回归覆盖初始/清空无误报、生成受阻时保留真实失败提示，见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)；本轮未提交。

2026-11-02 未排版时隐藏方案选择：单模块候选浮层仅在当前空间已有家具或开启有效排版预览时显示；空空间无预览、关闭预览、清空后不再留卡。组合候选仍需显式生成预览。构建、排版专项 UI 模拟回归（含初始/清空/空间切换/预览显隐）和差异检查通过，见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)；本轮未提交。

2026-11-02 布局参数区精简：按用户红框移除组合面板“标准方案间距”说明和三档快捷按钮，单模块高级参数同类入口同步删除；保留具体毫米输入与画布候选选择。前端构建、排版专项 UI 模拟回归、差异检查通过；本轮未提交，见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)。

2026-11-02 三档截图追修：复现预览关闭后点击候选仅切换高亮、画布保留原家具的问题，`selectCandidate` 改为显式开启预览（显式选模块同样开启）。截图尺寸 7524×2805 mm 的三档均为 12 工位/41%，但实际组间净距不同；工位候选卡改为数量 + 实际最小组间净距，复用画布测量，其他模块保留利用率。构建、规划纯函数、排版 UI 模拟回归及差异检查通过；新增截图尺寸测试覆盖关闭预览后点选、坐标变化、不落盘、应用与预览一致。未改用户真实布局或提交代码，详见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)。

2026-11-02 三档候选 v3（标准联动与展示精简）：修复 v2 仅标准方案跟随当前间距、紧凑/舒适仍用固定预设的问题；两引擎共用 `officeLayoutSpacingVariants`，按原三档相对差值从标准间距派生紧凑/舒适并重新求解，标准仍固定首位默认。几何相同去重、放不下提示、家具尺寸/其他预留与旧草稿保持。两面板右下角卡片只显示档位、数量/座位和利用率，去掉评分、人均余量及长段原因。验证：前端构建、`pnpm test:layout-planning`、`pnpm test:mixed-layout`、`OUT_DIR=/tmp/rsdp-layout-tier pnpm e2e:layout-planning`（模拟 API，默认选中/精简文案/切换/预览应用一致/撤销恢复）、`git diff --check` 通过，人工查看组合截图。构建有评分模块重复自动导入警告；真实业务服务与 Java/CAD 未新增验证，代码未提交。详见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)。

2026-11-02 三档间距候选 v2（按用户定稿「方案选择放在右下角、不用自定义、默认标准、根据标准变化而变化」）：候选卡从右侧栏移到画布右下角浮层——CanvasBoard 设计模式新增 `#layout-candidate-dock` 锚点（bottom-right、pointer-events-none 空容器），单模块面板与组合面板的候选卡经 `<Teleport defer>` 落入，浮层根加 `@pointerdown.stop`（同其他画布浮层，否则 pointerdown 冒泡到画布平移导致点击失效——e2e 暴露后修复）。去掉「自定义」候选：`officeLayoutSpacingMatches` 删除；tiered 两函数改为「标准档 = 当前间距（默认即标准值，用户改间距/点预设后标准档随之变化，故不需单列自定义）+ 紧凑/舒适预设档对比」，几何相同去重、失败进 warnings 不变；候选固定 标准→紧凑→舒适 顺序、不再按分数重排，candidates[0] 即默认标准基准（与 store.apply 索引 0=base 语义一致，面板选择逻辑零改动）；`spacingTier` 类型去掉 'custom'。面板提示文案同步。默认间距本身不变（旧行为不漂移），间距预设按钮保留。验证：`pnpm build`、`pnpm test:layout-planning`（三档断言改写：固定顺序/无自定义/标准随当前间距变化）/`test:mixed-layout`（同口径改写）、`pnpm e2e:layout-planning`（新增浮层归属与标准首位断言，数量 2~4 改 2~3）/`e2e:layout-regions` 全部通过；e2e 为模拟 API；代码未提交。

2026-11-02 三档间距出三个方案（按用户定稿「改成三档间距出三个方案」）：新增引擎层包装 `planTieredLayoutProposal`/`planTieredMixedLayout`——同一模块/目标/约束下按 紧凑/标准/舒适 间距预设各求解一次，每档取最佳方案作为候选（`spacingTier` + 标签前缀「紧凑 · …」），几何完全相同去重（不编造差异卡片）、放不下的档位进 warnings 说明；手动间距与三档都不一致时追加「自定义」候选（高级间距微调能力保留）；候选按既有口径排序（balanced 总分 / legacy 目标达成），推荐在首、candidates[0] 即基准，预览与 `store.applyLayoutProposal` 重算同函数保证应用=所选几何。面板候选区改走 tiered 函数（单模块+组合），底层单档 `planLayoutProposal`/`planMixedLayout` 语义与全部旧测试不变。面板提示文案同步说明档位语义。实测记录：自适应工位排布行距由 aisle/face 驱动且饱和，自定义间距易与档位几何撞车被去重（单测自定义取档间值 1000 规避）。验证：`pnpm build`、`pnpm test:layout-planning`（新增三档 9 断言）/`test:mixed-layout`（新增组合三档断言）/`test:layout-regions` 14 组/`test:layout-facilities` 7 组、`pnpm e2e:layout-planning`（候选卡档位标签断言，数量上限 3→4 容纳自定义）/`e2e:layout-regions`/`e2e:workflows`（3001，模拟 API）、`mvn -f backend/pom.xml test` 236 运行/0 失败/0 跳过（真实 PostgreSQL）、`git diff --check` 全部通过；e2e 为模拟 API；代码未提交。

2026-11-02 LAYOUT-039 A/B/C 方案层按用户要求整体移除：用户明确「流程太重，只需要展示 3 个方案、最终选一个、再基于它调整」，经确认执行全部移除（前端+后端，未提交代码删除后不可恢复）。删除：`office_layout_plan` 表（schema + 迁移）、方案 7 接口与 Service/Entity/Mapper/DTO、`VersionConflictException` 与 GlobalExceptionHandler 409 分支、SchemaInitializer 迁移块、OfficeLayoutPlanServiceTest/DatabaseTest、前端 LayoutPlanBar.vue/types layoutPlans.ts/e2e-layout-plans.mjs/package.json e2e:layout-plans、store 方案状态与动作（含 flushCanvasSave）、useOfficeApi 方案接口与 409 透传（request 恢复 HEAD 原样）；共享文件经逐块核对全部为 LAYOUT-039 改动后按文件还原，未触碰 LAYOUT-036 与历史内容。保留：LAYOUT-034/036 的 Top3 候选（点选预览→应用→画布继续调整，即用户要的轻流程）、原有「完成当前空间」确认排版→商品推荐链路（先于 LAYOUT-039 存在）。损失：e2e-layout-plans.mjs 内 LAYOUT-040 复制家具 store 级回归随文件删除（语义此前已读码核验达标）。LAYOUT-039 任务卡保留并标记「已按用户要求移除」，如效果图/预算下游确需方案快照契约可据此重启评估。验证（移除后实际执行）：`pnpm build`、`pnpm test:layout-planning`/`test:mixed-layout`/`test:layout-regions` 14 组、`pnpm e2e:layout-planning`/`e2e:workflows`（预览服务 3001，模拟 API）、`mvn -f backend/pom.xml test` 236 运行/0 失败/0 跳过（真实 PostgreSQL localhost:5434；236 = 原 249 − 方案服务 12 − 真实库 1，与删除面一致）、`git diff --check` 全部通过；代码未提交。

2026-11-02 LAYOUT-036 追加：间距预设档（按用户要求对齐原型）：核对原型 bundle 确认其「方案 A/B/C」是求解器 Top3 候选（桌型×行列去重签名 + 评分排序，SchemeDock.tsx），前后桌间距是全局参数（滑杆 + 紧凑0.8/标准1.0/舒适1.2m 预设），并非方案区分维度；据此按用户选择实现预设档而非间距候选。`officeAutoLayout.ts` 新增 `OFFICE_LAYOUT_SPACING_PRESETS`（紧凑 800/300/0、标准 900/600/0、舒适 1200/800/600，排间/同排/离墙毫米，策略初始值非规范），单模块排版面板（高级间距参数内）与组合布局面板共用，点击一键写入全部间距字段、之后仍可逐项微调；默认间距不变、旧行为不漂移。验证：`pnpm build`、`pnpm test:layout-planning`/`test:mixed-layout`、`pnpm e2e:layout-planning`（新增两面板预设断言，组合面板断言后恢复默认间距继续既有流程）通过；e2e 为模拟 API；代码未提交。

2026-10-31 LAYOUT-036 排版求解目标三口径与可解释评分（P0）：在既有「目标人数」之外新增 `fixed-quantity`（给定件数，校核能否放下并报告已放置/缺口）与 `max-capacity`（求当前约束集内容纳上限，结果附「非施工或法规核准容量」提示），`layoutPreferences` 新增可选 `objective`/`fixedQuantity`/`scoreMode`，缺省 target-seats 旧行为逐分位不漂移（旧单测原样通过锁定）。新增独立纯函数模块 `utils/layoutScoring.ts`（layoutPlanning re-export，因 test-mixed-layout 显式别名加载器无法递归解析重依赖图）：`layoutCandidateScoreDetail` 五子项加权（40/25/20/10/5 策略初始值）+ reasons/penalties 人读理由，`scoreMode:'balanced'` 按总分降序；`layoutTopologyKey` + `selectDiverseCandidates` 差异化 Top3（横/纵、网格/补位不同拓扑，20mm 级平移共享签名不再占满），不足按分数序补足不编造。单模块与组合布局两引擎同口径接入；面积推荐人数（净面积 ÷ AREA_PER_SEAT_HINT_M2 策略值）两个面板均可一键采用、不覆盖已填值；失败返回 `problemAdvice` 调整建议；开发 B 的 `facilityLayoutHints` 作为建议性警告接入两引擎（不阻塞）。候选仍为只读预览不落库，保存走 LAYOUT-039 方案服务，未新增平行数据库。性能修复：`planMixedLayout` 放置失败 `continue` 改 `break`（占用只增不减、语义等价），修复 max-capacity 500 件求解阻塞 UI 线程数秒。Kimi 原型黑盒实验因本环境无外部浏览器工具未执行（原型仅背景参考）。验证：`pnpm build`、`pnpm test:layout-planning`/`test:mixed-layout`（各含 LAYOUT-036 新增断言组）、`pnpm test:layout-regions` 14 组/`test:layout-facilities` 7 组、`pnpm e2e:layout-planning`（新增三口径切换与 balanced 评分断言）/`e2e:layout-regions`/`e2e:layout-plans`/`e2e:module-recommendations`/`e2e:workflows`（预览服务 3001）/`MOCK_API=1 pnpm e2e:smoke`、`mvn -f backend/pom.xml test` 249 运行/0 失败/0 跳过（真实 PostgreSQL localhost:5434；本任务未改后端代码，方案服务测试属 LAYOUT-039 范围）、`git diff --check` 全部通过；e2e 均为模拟 API。期间修复既有 e2e:layout-regions 探测脆弱性：`polygonFreePoint` 原按包围盒 2% 边缘探测，顶点编辑致形状倾斜 + 选中描边外扩包围盒后探针落出填充区（余量约 0.25px，LAYOUT-039 方案条占画布高度致缩放略降后暴露），改为按真实顶点屏幕坐标沿边中点向质心内收探测——测试探测加固，非应用逻辑改动。真实数据库+多楼层+多方案综合验收未做（OfficeLayoutPlanDatabaseTest 已覆盖方案服务本身的真实库行为），Kimi 实验未执行，验收框保持未勾选，详见 [LAYOUT-036](tasks/LAYOUT-036-solve-modes.md)；代码未提交（任务约束禁止 commit/push）。

2026-10-31 LAYOUT-039 真实 A/B/C 排版方案（开发 C，含 LAYOUT-040 核验）：新增 `office_layout_plan` 表（方案位 `(floor_id, space_id, scheme_code)`、幂等 `(floor_id, client_change_id)`、每空间唯一 active 三个部分唯一索引；schema.sql + 幂等迁移 `20261031_office_layout_plan.sql`）与 7 个接口（列表/单个/创建/保存/激活/确认/归档）。快照只由服务端从最新已保存画布 + `office_cart` 构建（家具含 productSelection、layoutPreferences、清单明细），`planRevision` 乐观锁——office API 首次引入真实 HTTP 409（`VersionConflictException` 携带当前修订 + `@ResponseStatus`，前端 `useOfficeApi.request` 透传 `$fetch` HTTP 错误）；创建/保存按 `clientChangeId` 幂等重放；从画布创建即当前工作方案（服务端原子 clearActive），复制不抢占；保存内容不变保持 CONFIRMED、变化回落 DRAFT；确认复用 `OfficeLayoutValidationPolicy` 红色硬阻塞口径签发并快照标记 layoutConfirmed，几何指纹（FLOW-001 白名单）变化读取时推导 STALE 并禁止确认；归档为逻辑归档释放方案位。前端：设计模式画布列顶部「排版方案」横条（初版放侧边栏头部，900px 视口挤压 DesignLayoutSidebar 滚动区致 e2e-layout-planning 回归失败，改横条——侧边栏纵向预算紧张，新增固定区块优先横向），A/B/C 方案位卡片（状态徽标/件数座位选品摘要/未保存改动标记/当前方案）、未保存改动切换三选对话框、只读对比面板（SVG 预览+指标+硬校验结论+商品在售性）；`store.init` 刷新恢复路径补载方案列表（不经过 enterDesign）；`createLayoutPlan` 本地同步清除同空间其他 active。C→E 契约已冻结于任务卡与 architecture.md（planId+planRevision 为不可变内容点）。LAYOUT-040 核验：`duplicateFurniture`（新 ID/+200 偏移/硬校验/清除选品与确认/同空间确认失效）读码达标并新增 store 级回归断言，底图透明度由 e2e-space-obstacles:71-75 覆盖，均未发现缺口未做修改。验证：`mvn -f backend/pom.xml test` 全量 249 运行/0 失败/0 跳过（真实 PostgreSQL `localhost:5434`，含新增服务 12 例 + 真实库 DDL 幂等/唯一约束/jsonb 回读 1 例，独立 test_ schema）；`pnpm build`、`pnpm test:layout-planning`/`test:mixed-layout`、新增 `pnpm e2e:layout-plans`（全 mock，覆盖创建/保存/切换/三选对话框/确认/失效/对比/409/归档/刷新恢复/复制回归）、回归 `pnpm e2e:layout-planning`/`e2e:module-recommendations`/`e2e:space-obstacles`/`e2e:workflows`（预览服务 3001）、`git diff --check` 全部通过；e2e 均为模拟 API 不代替真实持久化验收，真实部署环境多方案/多楼层/多浏览器并发综合验收未执行，验收框保持未勾选，详见 [LAYOUT-039](tasks/LAYOUT-039-saved-layout-plans.md)；代码未提交（任务约束禁止 commit/push）。

2026-10-31 修复线上「登录后仍提示请先登录」：用户报 `https://rooom.vip/office/` 登录后侧栏红字「请先登录」。实测对比两个入口：根路径 `:8081` 匿名请求 `/api/v1/office/projects` 正常 401，而 `/office/` 子路径入口返回 HTTP 200 + `code:403`，且匿名可读全部商品数据。定位为外层 nginx 的 `X-Forwarded-Prefix: /office` 经后端 forwarded headers 处理后并入 `getRequestURI()` 与 `contextPath`，`AuthFilter.shouldNotFilter` 直接 `startsWith("/api/v1/")` 判断不匹配，导致过滤器在子路径入口下对 `/api/v1/**`、`/uploads/**` 整体跳过——登录态 401 拦截失效（匿名可访问 API），且 `CurrentUserContext` 从不设置，PROJECT-004 的 `currentUser()` 对已登录用户也一律抛「请先登录」（10-21 部署验证时 PROJECT-004 尚不存在，无接口读取上下文，问题隐形）。修复：`AuthFilter` 路径判断前先剥离 `contextPath`（根路径入口 contextPath 为空、行为不变），一处改动同时恢复登录态拦截与用户上下文；部署侧 `X-Forwarded-Prefix` 保留（后端生成资源 URL 依赖它）。新增 `AuthFilterTest` 3 例（前缀下过滤/放行、根路径行为不变、鉴权关闭跳过）。验证：`mvn -f backend/pom.xml test` 全量 236 运行/0 失败/0 错误/3 跳过（surefire 汇总口径，43 个测试类）；**修复仅完成代码与本地测试，需重新构建部署后端镜像后线上才生效**，真实登录链路复测留待部署后执行；已提交 a965f2e，随后 3a15e3c 提交同批工作区初始化/顶栏文件，均未推送。

2026-10-30 合并 origin/main（5 个提交：扩充房间类型与视觉识别类型集、布局选品底图默认透明度 50%、组合预览应用前手动拖动、进入排版不再默认选中功能模块、椅子与沙发图例朝向约定修正）：快进合并无冲突（GEOM-016/018 提交 7cb22dd 此前已由并行会话推送到远端）；对侧「不默认选中功能模块」漏改 `e2e-single-space.mjs`，本侧按同一模式补齐——进入排版/刷新/切换空间后显式点选「办公工位」品类，切回 ROOM-L 后重新在产品选型目录选中模块（点卡片主体选中不跳转；`open` 是 DOM 属性需读 property 判断展开）。合并后验证：`pnpm build`、`pnpm e2e:layout-regions`/`e2e:space-obstacles`/`e2e:single-space`/`e2e:layout-planning`、`mvn -f backend/pom.xml test`（全量通过）、`git diff --check` 通过；4 个顶栏/工作区初始化文件仍为其他会话未提交改动，未混入。

2026-10-30 GEOM-016 家具布置区 + GEOM-018 设施/点位标注（开发 B）：ZoneObject 新增可选 `layoutRegions`（多布置区：零/一/多个，最多一个主区；矩形拖绘与逐点多边形绘制、改名/设主/启停/显隐、移动/顶点编辑、删主升主、每边长度与距墙只读量测）与 `facilities`（消防/电箱=占用型多边形、踢脚线=线型、电源/弱电=点位；全部提示型，不扣净面积、不阻断排版，操作净空仅接受人工标注数值）。有效可排区 = 启用区并集 ∩ 空间净轮廓（`allowedPlacementAreas`：null=无启用区回退全房间、[]=无可排交集、多块多边形绝不退化为包围盒），手动放置/`planLayoutProposal`/`planMixedLayout` 与服务端 `OfficeLayoutValidationPolicy` 同语义核验（畸形/越界区域服务端跳过不拒存，UI 标记「需人工修复」，不静默裁切）；几何变化只失效本空间排版确认，不触碰开发 A 的 reviewConfirmation（白名单未动）。坐标与障碍同约定：polygonMm/pointsMm 世界毫米 Y 向上。无数据库迁移（objects_json jsonb 透传），GEOM-016 任务卡按多布置区定稿重写、GEOM-018 任务卡本次新建。验证：`pnpm build`、纯函数 `test:layout-regions` 14 组 + `test:layout-facilities` 7 组、全量单测（space-boolean/layout-planning/mixed-layout/layout-references/layout-channels/furniture-snap/adaptive-layout/obstacle-window）、`mvn -f backend/pom.xml test` 233 运行/0 失败/3 跳过（含新增布置区服务端 6 例）、`pnpm e2e:layout-regions`（新，模拟 API）、回归 `pnpm e2e:space-obstacles`/`e2e:single-space`/`e2e:layout-planning`、`git diff --check` 通过；e2e:layout-planning 运行会在 frontend/ 下产生 `C:/Users/...` 截图目录（该脚本既有硬编码 Windows 临时路径），已清理。真实数据库保存回读与真实业务排版验收未执行，详见 [GEOM-016](tasks/GEOM-016-layout-boundary.md)、[GEOM-018](tasks/GEOM-018-spatial-facilities.md)；已提交 7cb22dd（当日随后被并行会话推送到 origin/main）。

2026-10-29 登录后工作区状态修复与顶栏真实角色：用户报「登录后点编辑看不到协作者、右上角显示设计师」，定位为 `workspace.init()` 在项目列表请求失败（后端重启中/旧 401）时落入兜底「默认办公项目」且 `initialized=true` 永久锁定，整会话不再加载真实项目（含成员）。修复：失败不再锁定 initialized，`app.vue` 在路由变化时自动重试，登录恢复后自愈换真数据；顶栏「R/设计师」硬编码改为真实用户——头像取显示名首字符、显示 displayName 与角色徽标（系统管理员/协作者，开发模式仍为设计师），随路由刷新会话。验证：`pnpm build`、`MOCK_API=1 pnpm e2e:smoke`、`pnpm e2e:workflows`（自建 3001 端口）、`git diff --check` 通过；真实会话链路待用户刷新页面实测。

2026-10-29 合并 origin/main（4 个提交：组合布局三段式选品、单空间建筑标注与图纸对照、商品图片空列表兼容、座椅净空改提醒）：merge-tree 预检仅 `docs/status.md` 冲突，双方当日记录全部保留（本侧在前）；SpaceReview.vue/stores office.ts/architecture.md 自动合并。合并后状态验证：`mvn test` 228 运行/0 失败/3 跳过、`pnpm build`、`MOCK_API=1 pnpm e2e:smoke`、`git diff --check` 通过；`pnpm e2e:space-review` 在「手动空间 4」排版侧栏改名步骤（`getByRole('button', { name: '手动空间 4' })`）超时——与对侧会话在其记录中声明的既有未过项一致（LAYOUT-013 排版面板改版区域），非本次合并引入，留待对侧跟进。已提交本地两个提交（72a7430 代码、3c58c99 文档）与合并提交 7fab5c1，未推送。

2026-10-29 AUTH-003 系统管理员与用户管理（最小方案，按用户确认）：启用既有 `office_user.role` 字段（仅 ADMIN/USER 两档，不建组织树/RBAC）。新增 `OfficeUserAdminService`/`OfficeUserAdminController`（`/api/v1/office/admin/users` 列表/创建/停用启用/重置密码/删除），逐接口服务端校验 ADMIN（开发模式放行，同 PROJECT-004 约定）；创建校验用户名格式与唯一、显示名必填、初始密码 ≥6 位、角色仅 USER/ADMIN，只存 PBKDF2 哈希；停用不能停自己、至少保留一位在用管理员，停用与重置密码即删该用户全部会话。随后按用户要求补**删除账号**：硬删除，不能删自己、至少保留一位在用管理员、仍是项目负责人的账号拒绝删除（协作者关系与会话一并清除），前端行内两步确认。前端新增 `/users` 用户管理页（身份核验、创建表单、行内重置密码/删除）与侧栏「系统管理」入口（仅管理员可见，服务端仍独立校验）。本地开发库 `admin` 已提升为 ADMIN。项目负责人与全局角色无关，仍在项目内指定。验证：`mvn -f backend/pom.xml test` 228 运行/0 失败/3 跳过（含新增 7 项）、`pnpm build`、`MOCK_API=1 pnpm e2e:smoke`、`pnpm e2e:workflows`、`git diff --check` 通过；真实管理员链路联调与页面 e2e 断言留待后续，详见 [AUTH-003](tasks/AUTH-003-user-admin.md)；代码未提交。

2026-10-29 修复 401 响应缺 CORS 头：用户报「GET /api/v1/office/projects Failed to fetch」，定位为会话失效后 AuthFilter 短路返回 401，而 CORS 只配在 MVC 层（过滤器之后），浏览器拿不到 Access-Control-Allow-Origin 报成网络错误。`WebConfig` 新增最高优先级 `CorsFilter` 注册（与 MVC 映射同一套规则），过滤器短路响应也带 CORS 头。验证：`mvn -f backend/pom.xml test` 221 运行/0 失败/3 跳过、`curl` 复现确认 401 无 CORS 头（修复后行为待后端重启实测）；用户侧需重启后端并重新登录。

2026-10-29 PROJECT-004 项目成员与参考图（按《开发 A 实施设计文档 V1.1》实施）：新增 `office_project_member` 表（每项目恰好一位 LEADER、零至多位 COLLABORATOR，偏唯一索引兜底）与 `office_design_project.reference_images` JSONB；创建项目单事务写入项目/楼层/成员/参考图，成员集合校验（负责人必填且有效、不与协作者重合、协作者不重复）与参考图校验（≤10 张、仅本站 `/uploads/images/` 相对路径）。新增 `CurrentUserService`/`OfficeProjectAccessService`/`AccessDeniedException`（Result.code=403），鉴权仅在 `rsdp.auth.enabled=true` 时强制（关闭保持开发行为）；项目列表按成员过滤，成员原子替换仅负责人可用，既有楼层接口（画布/选品/消息/重置）经 `requireFloorAccess` 收口。前端新增成员编辑器（负责人选择+协作者搜索标签）与参考图多图上传组件，接入创建/设置对话框，项目树项目名下方展示负责人与协作人数。验证：`mvn -f backend/pom.xml test` 221 运行/0 失败/3 跳过（含新增服务与访问校验用例）、`pnpm build`、`MOCK_API=1 pnpm e2e:smoke`（自建 3001 端口）、`pnpm e2e:workflows`、`git diff --check` 通过；UI 均为模拟 API，真实用户链路联调、旧项目成员补录与图纸/效果图/模板接口鉴权收口留待后续，详见 [PROJECT-004](tasks/PROJECT-004-project-members.md)；代码未提交。

2026-10-29 FLOW-001 office_canvas 空间复核确认（SPACE_REVIEW，同 V1.1 文档）：新增 `POST /api/v1/office/floors/{floorId}/spaces/{spaceId}/review-confirm`——严格 `baseCanvasRevision` 校验、成员访问、空间几何有效（复用抽取的 `OfficeCanvasReviewPolicy.requireZoneValid`）后由服务端签发 `reviewConfirmation` 凭据（状态/确认修订/确认人/时间）并追加新画布修订；已确认且几何未变的重复确认幂等返回不增修订。`saveCanvas` 由服务端按确认时的几何白名单快照（轮廓/尺寸/障碍/单位等，名称备注颜色除外）重建凭据：客户端伪造一律剥离，几何变更转 STALE，改回与快照一致恢复 CONFIRMED（数字按数值等价比较）。前端核对列表展示「已确认复核/复核失效」徽标与确认按钮（仅毫米单位；按用户反馈按钮平时收起、悬浮该行才浮现，与删除 ✕ 同模式，「确认中…」保持可见），确认前先同步保存冲刷防抖队列，保存返回合并服务端凭据。该确认为可选项，不是进入排版门槛，不改变 FLOW-002 提示语义；普通 saveCanvas 严格版本锁留待后续评估。验证：`mvn test` 同上全量通过（含新增 `OfficeSpaceReviewServiceTest` 签发/严格 base/幂等/伪造剥离/STALE 与恢复用例）、`pnpm build`、`pnpm e2e:space-review`、`MOCK_API=1 pnpm e2e:smoke`、`git diff --check` 通过；真实数据库集成未执行，详见 [FLOW-001](tasks/FLOW-001-spatial-confirmation.md)；代码未提交。

2026-10-29 会议长边座椅居中修正：横排坐标由桌面左缘基准改为桌面中心基准，解决上下各 4 把椅子整体偏左的问题；新增排中心对齐和桌面覆盖范围断言。真实会议室三种候选的上下排中心均与桌中心一致，实际组合预览已人工核查，未覆盖正式家具。`test:mixed-layout`、build、layout-planning 通过；UI 回归使用模拟 API，详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-29 组合布局门洞避让修复：移除对 `zoneLayoutExclusions` 输出的二次 Y 轴翻转，解决门洞被映射到另一侧后右上柜漏判的问题。新增玄关柜不得压占门洞净空断言；真实会议室只读复算三种候选均为桌居中、10 椅围桌，柜与门洞碰撞检查全部为 `false`，未覆盖正式家具。`test:mixed-layout`、build、layout-planning 通过；UI 回归使用模拟 API，详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-29 会议区居中与锚点评分优化：会议场景整体居中，玄关/吧台提供不同沿墙位置；排序先比较会议区中心偏移再比较紧凑度，避免主要家具挤在角落。真实会议室三种候选均为桌居中、柜沿不同墙边，算法、构建、layout-planning 和 `git diff --check` 通过；UI 均为模拟 API，详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-29 自动组合功能包改为真实场景结构：会议桌居中，椅子沿长边两侧及短边相向布置；沙发/会客形成交流区，不再主家具与配件逐行拼接。预览、应用和碰撞共用旋转与毫米几何。真实会议室只读复算生成 11 件会议组合，算法、构建、layout-planning 和 `git diff --check` 通过；UI 均为模拟 API，详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-29 自动组合布局改为先选需求、再生成交互：单模块选择不立即出图，多模块需点击「生成组合预览」，随后选择并应用候选。组合求解提供工位集中、会客优先、沿墙收纳三种整体策略，按目标缺口、跳过品类与紧凑度排序，最多 3 个候选；统一检查轮廓、保留家具、建筑约束和通道，预览与应用按索引共用几何。`test:mixed-layout`、build、layout-planning、module-selection、auto-layout 和 `git diff --check` 通过；UI 均为模拟 API，详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-29 离墙与座椅净空改为提醒不拦截：默认 560mm 和椅子活动区属于策略值，不再阻止确认或保存；推荐区域仅提示现场复核。前后端继续拦截实际越界、重叠、禁放区、通道、无效几何和目标人数不足。Java 全量 205 项（202 通过、3 跳过）、前端构建、layout-planning、auto-layout、module-recommendations 和 `git diff --check` 通过；已重启本地后端并实测真实款式推荐加载 52 个兼容规格，旧离墙错误不再出现，详见 [LAYOUT-035](tasks/LAYOUT-035-warning-levels-and-advice.md)。

2026-10-29 布局选品完整移植「图层与对照」面板：样式与空间总览一致，支持原始图纸、默认 75% 透明度、设计空间轮廓、实际尺寸标注和原始识别轮廓独立开关，不再使用简化透明度面板。`pnpm build`、space-obstacles（含全部图层开关）、layout-planning、single-space 和 `git diff --check` 通过；UI 均为模拟 API。

2026-10-29 门洞预览修正：布局选品绘制门洞净空时，拖动过程中即按最终几何显示四分之一圆弧，不再先显示矩形、松手后才变形。`pnpm build`、space-obstacles（含拖动中弧形断言）和 `git diff --check` 通过；UI 使用模拟 API。

2026-10-29 总览返回按钮去重：未放大时保留「放大核对当前空间」，放大后仅显示「显示全部空间」，移除重复的「返回全图」。构建和 `git diff --check` 通过；space-review 已执行，但在既有「手动空间 4」排版侧栏改名用例处超时，未记为全量通过。

2026-10-29 四类建筑标注迁至布局选品：柱、门洞净空、窗和禁放区统一在单空间设计中创建与编辑，空间总览移除对应按钮和选中/拖动能力；保留既有约束显示与排版避让。支持拖框、移动、角点/弧线缩放、数值尺寸、门洞换向、柱/窗贴墙吸附、删除及刷新恢复，保存失效不再强制跳回总览。单空间设计新增原始图纸对照层，复用来源到毫米变换，支持显示开关和透明度调节，不改变几何。`pnpm build`、space-obstacles、layout-planning、single-space 和 `git diff --check` 通过；UI 均为模拟 API，详见 [GEOM-013](tasks/GEOM-013-unify-exclusions-into-obstacles.md)。

2026-10-29 自动布局与产品选型改为并列排版路径：自动布局按功能模块、实际空间、目标人数和约束生成座位排列与候选方案，应用后可进入产品选型手动调整，或确认排版并直接进入款式推荐。产品选型作为手动排版工作台，支持位置、尺寸、旋转、复制、删除、逐件添加和清空；选中家具后点击新图例可直接替换模块，保留 ID、中心和旋转，校验失败不改旧家具，成功后清除旧选品、确认失效并可一次撤销。图例主卡片不再默认跳回自动布局，独立「自动」按钮保留显式跨路径入口。自动布局页已恢复统一「清空排版」，同时取消全部功能模块选择并清除预览；操作区不再显示黄色/说明性策略提示，只保留阻止应用或确认的红色错误。款式推荐继续要求先确认排版。另修复商品详情缺少 images 时的运行时异常。构建、module-recommendations、module-selection、layout-planning、auto-layout、adaptive-layout、furniture-modules、custom-modules、reference-layouts、layout-references、single-space、delete-modules、workflows、MOCK smoke 和 `git diff --check` 通过；UI 均为模拟 API。通道长专项在确认阶段超时，未记为通过；详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-28 核对页改版与多楼层合并整合：空间核对左侧改内嵌紧凑项目树（后按用户要求删除该面板，回归画布+右栏两栏）、删除独立 SpatialInspector、新增 CustomerRequirementsBlock、识别空间卡片恢复并补用途区域。合并冲突解决遗留的声明丢失（workspace/status/dimensions/displayedZones 等）已补回；图层面板滑块遮挡空间手柄，移到画布右上角；canvas.vue 在楼层加载途中不再误剥 zoneId。验证：`pnpm build`、e2e:space-review、drawing-entry、annotations、project-floors、MOCK smoke 通过。遗留：e2e-selected-space-entry 第二轮迭代 advance 未跳转待跟进（enterDesign 门槛排查中）。

2026-10-28 识别空间与客户需求移到空间核对右侧栏（按用户要求）：页面回到三栏——左栏只留「项目与空间」楼层树（+底图/副本说明、加载示例），右栏为「客户需求」+「识别空间」列表（选择/改名/删除/手动画新空间均随迁）。客户需求块从 ProjectFloorTree 抽为 `CustomerRequirementsBlock.vue`（双击就地编辑 + 编辑对话框行为不变），树组件新增 `requirements` 属性（默认 true，仅空间核对页传 false 避免重复）；AppSidebar 等其他页面不受影响。≤1000px 时右栏整行下折（max-height 340px）。随后按用户反馈简化列表操作：**点击空间名直接就地改名**（移除独立「改名」按钮，hover 名字显示下划线提示；描点/校准/画区期间不响应），**删除改为小 ✕ 图标**（hover 显示「删除空间」提示，Aria 标签不变）；再按用户反馈（✕ 太丑、提示不明显）改为**平时收起、悬浮整行才浮现**的描边小方块（悬浮变红），提示改为左侧深绿气泡（`data-tip` 伪元素，替代慢速原生 title）；空间卡片由 button 改为 role=button 的 div 以支持名字内嵌点击。再按反馈（按钮游离在卡片外很别扭）把 ✕ **收进卡片右缘、垂直居中**悬浮浮现，卡片两行右留 26px 避让，点击带 `.stop` 不触发选中。验证：`pnpm build`、`pnpm e2e:space-review`（改名断言改为点击空间名）、`pnpm e2e:project-floors`、`MOCK_API=1 pnpm e2e:smoke`（自建 3001 端口）、`git diff --check` 通过；代码未提交。

2026-10-28 空间核对右栏属性面板整体移除（按用户要求）：「图层与对照」（原始图纸/底图透明度/设计空间轮廓/实际尺寸标注/原始识别轮廓）移到中间画布右下角浮层，「空间用途」下拉移到画布左上角（带当前空间名）；右栏 SpatialInspector 组件删除。名称/宽深编辑走画布点空间标签的内联表单（既有），两点校准走工具条按钮（既有）；「恢复本次识别轮廓」按钮与精确净面积读数随面板一并移除（面积看左侧列表，1 位小数）——取舍经用户确认「全部移除」。浮层在逐点描/重描/校准/合并剔除/障碍标注等画布采点期间自动收起，且图层浮层仅开关与滑杆本身可点（其余区域指针穿透），避免遮挡画布点击与 se 缩放手柄。e2e 适配：面积断言改读列表选中行（43.2/36.0/24.0/20.0/5.5/7.5 m²）、尺寸编辑改画布标签内联表单、「边界重叠/轮廓不一致」提示断言改列表「需复核」徽标、改名改列表行内表单、新增图层开关定位于画布浮层与左上角用途下拉断言。验证：`pnpm build`、`pnpm e2e:space-review`、`MOCK_API=1 pnpm e2e:smoke`（自建 3001 端口）、`git diff --check` 通过；代码未提交。

2026-10-28 方案页需求/批注面板配色柔化：按用户反馈（需求描述亮蓝、客户批注亮黄过于突兀），改为贴合站点暖色调的浅色版——需求描述 `#087dbb` 实蓝 → 浅蓝底 `#eef6fb`+蓝灰文字，滚动条/正文字色同步减淡；客户批注 `#fff36a` 亮黄 → 米黄底 `#fdf9e7`+橄榄文字；均补细边框与 hover 浅一档。验证：`pnpm build`、改版后截图人工核对通过。
2026-10-28 通道设置移至画布工具栏：在禁放区图标后新增“通道”图标和弹出操作区，支持添加纵/横通道、宽度、位置、起终点、两侧净距及仅从二排起；排版参数区旧通道面板移除，画布拖动与确认避让继续共用 `layoutPreferences.channels`。构建通过，通道新增及后续编辑步骤已跑通，截图人工核查；长专项仍在既有“家具越界/离墙不足”确认约束处失败，未记为全量通过。

2026-10-28 禁放区入口移至画布工具栏：按用户反馈移除排版参数区“入口与禁放区”设置，顶部工具栏在“效果预览”后新增门形禁放区图标，点击携带当前空间返回总览并聚焦标注；排版继续读取总览建筑约束，避让语义不变。layout-planning、space-obstacles 和构建通过，跳转截图已人工核查，均为模拟 API。

2026-10-28 多选功能模块组合布局：按用户澄清将功能品类改为可多选；单选继续原排版，两个及以上进入 `MixedAutoLayoutPanel` 和 `mixedLayout` 组合路径，按钮移到组合数据下方。组合包覆盖办公桌椅、沙发茶几、会议、茶桌、餐厅、玄关、娱乐、吧台和会客，办公桌椅跟随目标人数，其他默认一套，不按空间尽量排满；新增茶桌、餐桌、游戏桌、玄关柜、吧台、吧椅六个真实图例（目录 35 个）。`applyMixedLayoutProposal` 保留手动家具、替换旧自动组并维持撤销/确认失效/持久化。`test:mixed-layout`、build、layout-planning（多选组合、4 件非最大化、应用撤销）、module-selection、auto-layout、module-recommendations、furniture-modules、workflows 和 `git diff --check` 通过；组合界面截图已人工核查，UI 均为模拟 API。

2026-10-28 布局选品职责再划分：按用户反馈将完整家具图例、自定义模块和具体产品调整统一留在「产品选型」；「自动布局」改为房间类型、九类推荐功能品类、自动布局及尺寸/旋转/复制/删除调整。品类只决定初始推荐模块，不限制任何空间后续选品。当前模块 ID 在三页间共享，切换/刷新保持选中；新增 `duplicateFurniture` 复用硬校验及撤销失效链。构建及 single-space、auto-layout、layout-planning、module-selection、module-recommendations、custom-modules、furniture-modules、adaptive-layout、reference-layouts、layout-references、delete-modules、workflows 和 `git diff --check` 通过；新版自动布局/产品选型截图已人工核查，UI 均为模拟 API。

2026-10-28 布局选品三段式右侧工作台第一版：按用户参考图将原左侧排版面板迁入右侧，提供绿色选中的「自动布局 / 产品选型 / 款式推荐」三页签。自动布局保留模块、参数、排布、候选和预览，新增识别房间类型修改且不再强制返回总览；产品选型支持已排家具选择、毫米尺寸调整、旋转、删除、逐件添加与确认；款式推荐沿用真实 SKU 匹配。新增 `updateZoneType` 保留设计上下文、`resizeFurniture` 复用硬校验及撤销失效链，右栏可折叠且 900px 高度主操作可见。`pnpm build`、single-space、auto-layout、layout-planning、module-selection、module-recommendations、workflows 和 `git diff --check` 通过，三页截图已人工核查，UI 均为模拟 API。通道长专项在既有“家具越界/离墙不足”确认约束处未通过，未记为通过；详见 [LAYOUT-013](tasks/LAYOUT-013-layout-panel-ux.md)。

2026-10-28 普通办公排版离墙默认值归零：按用户要求配合过道功能，将 `OFFICE_LAYOUT_SPACING.wallMm` 及 general 单件居中/按场地排布预设从 300 mm 改为 0 mm；旧实例仍恢复已保存参数，座位侧继续按 `max(离墙, 组间过道, 座椅伸出)` 计算，会议桌独立的 1200 mm 默认值不变。同步当前 README/架构默认值及自动排版边界断言。`pnpm build`、`test:auto-layout`、`test:arrangement-presets`、`test:layout-planning`、`test:adaptive-layout`、`e2e:auto-layout`、`e2e:layout-planning` 和 `git diff --check` 通过；UI 使用模拟 API。

2026-10-28 总览与排版共用项目空间树：按用户要求将空间核对页独立“识别空间”栏并入最左侧当前楼层下，移除重复项目/楼层树和独立空间栏。总览空间项按后续反馈恢复紧凑单行样式，不显示“可用”和“改名”按钮，双击名称改名并保留删除、展开及示例加载；右侧空间属性通过“编辑”按钮修改名称，尺寸、面积和复核状态集中在属性面板。总览点击通过 `activeZoneId` 联动画布与右侧属性；排版模式继续通过 `designZoneId`/`enterDesign` 切换空间并保留状态、件数和确认汇总。画布选中靠后空间时项目树自动展开，左侧删除后清理失效聚焦，总览改为画布+属性两栏。`pnpm build`、`pnpm e2e:space-review`、`pnpm e2e:drawing-entry`、`node scripts/e2e-selected-space-entry.mjs`、`pnpm e2e:single-space`、`pnpm e2e:project-floors`、`pnpm e2e:workflows` 和 `git diff --check` 通过；UI 均为模拟 API，未执行真实后端集成，详见 [LAYOUT-009](tasks/LAYOUT-009-design-space-switcher.md)。

2026-10-28 方案页效果图占位清理：按用户反馈（无效果图的空间仍显示三个「尚未生成」黑框），预算清单空间详情条的效果图卡改为**只渲染真实生成任务**——没有任何生成任务时整卡隐藏，槽位数量=实际任务数（最多 3），成功显示图片、生成中/失败显示对应状态文字，不再出现占位黑框；移除不再使用的 renderAt 辅助。验证：`pnpm build`；双场景探针核对（无任务→0 卡 0 槽，1 成功+1 生成中→1 卡 2 槽 1 图）；e2e:workflows、MOCK smoke 通过。

2026-10-27 楼层下空间列表：按用户要求将设计页顶部“排版空间”下拉迁移到左侧当前楼层下，空间项保留排版状态/件数、当前高亮与前后切换；各楼层独立折叠并本地持久化，点击空间沿用 `enterDesign` 和 URL 同步，不改后端及几何/家具数据。项目楼层与单空间专项覆盖折叠、刷新恢复和空间隔离；实际执行结果见 [LAYOUT-009](tasks/LAYOUT-009-design-space-switcher.md) 与本次交付记录。

2026-10-27 全局直角与无缝布局：按用户反馈在 `main.css` 对所有元素及伪元素统一取消圆角和阴影，覆盖空间树、排版、画布、选品、商品、方案、表单和弹窗。空间核对三栏、单空间三栏及普通页面容器去除外圈留白和主要栏间 `gap`；上传、商品库、导入、审核、手工录入、导入记录、商品详情和方案页同步展平，保留表单字段及操作组的必要内部间距。设计页标题/副标题及重复返回区已删除；空间核对也已接入同一项目侧栏、顶部工作区栏和步骤导航，移除独立 RSDP 顶栏、介绍区及底部说明条，两种空间工作区切换时框架保持一致。顶部步骤栏左侧集中展示项目/楼层、空间设计、当前图纸和当前空间模板，模板保留查看入口，侧栏和排版面板的重复摘要已移除。`pnpm build`、空间核对、单空间、完整工作流、MOCK 冒烟和 `git diff --check` 通过；上传、两种空间工作区、方案、商品库桌面及 390px 窄屏截图已人工核对，UI 均为模拟 API。

2026-10-28 逐点描 Enter 保存：按用户要求（保存空间应该可以按 Enter）在回退后的点击描点上补回这一项——逐点描 ≥3 点可按 Enter 落库（输入框聚焦时不拦截），提示条显示「Enter 保存」。验证：`pnpm build`、`pnpm e2e:space-review`（新增 Enter 保存/撤销断言）、`MOCK_API=1 pnpm e2e:smoke`（自建 3001 端口）、`git diff --check` 通过。
2026-10-27 GEOM-017 逐点描交互探索后按用户决策**完全回退**：曲线/划线/draw.io 画法及橡皮筋、Enter 保存等全部移除，SpaceReview/SpatialCanvas 描点链路恢复 `origin/main` 行为（git diff 核对零残留，[任务记录](tasks/GEOM-017-sketch-curves.md) 存档各轮方案与回退原因）；合并/剔除、窗标注、工具条图标等其余改动不受影响。验证：`pnpm build`、`pnpm e2e:space-review`（GEOM-017 段落移除后旧断言全保持）、`MOCK_API=1 pnpm e2e:smoke`（自建 3001 端口）、`git diff --check` 通过。

2026-10-27 GEOM-015 窗标注：按用户要求（窗与障碍物一样挂在单空间内）实现（[任务记录](tasks/GEOM-015-window-openings.md)）。障碍体系新增 `WINDOW` 类型（前后端契约同步）：单空间焦点内沿墙拖矩形标注，复用障碍移动/角点调整/删除/贴墙吸附/撤销链路；定稿为**标注型约束**——不扣净面积、不进排版避让与通道疏散阻挡、服务端排布校验跳过（仍校验几何有效性），窗台高与窗下矮柜规则待业务确认。标柱/门洞/禁放区按钮同步补图标。验证：`pnpm build`、`pnpm test:obstacle-window`（7 项）、`pnpm e2e:space-review`（新增窗标注断言）、`mvn test` 全量 205 项（新增窗不拦截已确认排版用例）、`MOCK_API=1 pnpm e2e:smoke`、`git diff --check` 通过；真实数据库链路与业务验收未执行。

2026-10-27 GEOM-014 空间合并与剔除：按用户给出的目标画图工具条盘点缺口并立卡——本轮实现合并/剔除（[任务记录](tasks/GEOM-014-space-merge-subtract.md)），窗标注与布局边界分别立卡 [GEOM-015](tasks/GEOM-015-window-openings.md)/[GEOM-016](tasks/GEOM-016-layout-boundary.md) 待启动。空间核对工具条新增「合并空间」「剔除区域」两步点选：布尔引擎用新增依赖 polygon-clipping（`utils/spatial/boolean.ts` 封装，0.01 取整+ringProblem 校验后落库），结果为多块/带孔洞按定稿拒绝并给可操作提示；合并迁移家具/障碍/选品并删除被并入空间，确认与排版失效，单次撤销完整恢复。验证：`pnpm build`、`pnpm test:space-boolean`（10 项）、`pnpm e2e:space-review`（新增合并/剔除/拒绝/撤销断言）、`MOCK_API=1 pnpm e2e:smoke`（自建 3001 端口）、`git diff --check` 通过；随后按用户要求补齐工具条图标（AppIcon 扩展 cursor/scissors/merge/fitScreen，图标在上文字在下，e2e 画布定位改 aria-label），build/space-review/smoke/diff-check 复验通过；真实数据库链路与业务验收未执行。

2026-10-27 服务端确认校验对齐方向性座椅净空：按用户反馈（已确认排版被后端以「已确认家具离墙或通行预留不足」拒存，后续编辑保存不上、刷新后回退，表现为"删除没反应"），定位为 7b3dcd2 前端改方向性规则（桌子只留座椅侧、屏风/桌板侧可靠墙）后服务端 `OfficeLayoutValidationPolicy` 仍四边整体外扩。后端移植 `seatSideRect` 语义：非座椅按 kind（desk 含 560 默认、L/U 卡位转角两边含镜像）只校验座椅侧，椅子四边保留 max（离墙，组间过道）；内建模板 kind 表+自定义模块快照读取。新增 3 个用例并更新 1 个旧语义用例，`mvn test` 全量 204 项通过（0 失败）。

2026-10-27 合并 origin/main 多楼层项目工作区：merge-tree 预检无冲突，stash→merge→pop 落地，重叠文件（office.ts/status.md/architecture.md）自动合并成功；修复远程 `e2e-project-floors.mjs` 缺 `/api/auth/me` mock（本地 VITE_AUTH_ENABLED=1 下跳登录页超时），合并干净构建上 floors/space-review/drawing-entry/aisle-channels/smoke 全通过。用户环境 404 系 IDEA 旧后端进程未重启，重启即加载新接口。

2026-10-26 排版简化四件套：按用户反馈（排版逻辑太复杂、限制太多）——①**阻塞降级为提示**：手动移动/旋转/逐件放置拆出硬校验（`officePlacementHardProblem`：越界/重叠/入口禁放区仍拦截）与软提示（`officePlacementSoftWarning`/`officeFurnitureMoveWarning`：座椅侧 560mm 净空不足只提示「已生效；确认排版时会被拦截」不再拒绝操作），严格确认语义（`officePlacementProblem`/confirmedLayoutProblem/后端核验）不变；②**两档界面**：侧栏新增「高级选项（拉椅预留/通道）」与参数页「高级间距参数」两个默认收起的折叠块，默认只剩选模块→选排布→应用→确认；③**排布推荐化**：排布页标记「推荐」徽标（默认选中项）并提示可直接应用；④通道面板移入高级选项（通道/入口联动提示本就只在有通道时出现，无需改逻辑）。验证：`pnpm build`；`test:layout-planning/layout-channels/arrangement-presets/adaptive-layout/reference-layouts`、e2e-aisle-channels（高级选项嵌套适配+既有断言）、e2e:layout-planning/meeting-layout/adaptive-layout/workflows、MOCK smoke 通过；阻塞拆分经 Node 单测级探针逐条断言；推荐徽标与折叠面板截图人工核对。注意：`test:auto-layout` 的「面对面默认留出座位侧净距」旧断言（900）已按 LAYOUT-038 定稿值（自动加宽至 1300）更新并通过；e2e-custom-modules/multi-furniture/furniture-modules/reference-layouts 启动段失败为基线既有问题。

2026-10-26 职员桌旋转被拒原因明示：按用户反馈（职员桌点旋转无反应），定位为 10-22（7b3dcd2）引入的方向性座椅净空校验——桌子旋转 90° 后座椅侧朝向改变，若该侧离墙不足 560mm（如贴墙工位转成面向墙）即被 `officePlacementProblem` 拒绝，属既有设计而非回归；但原提示只笼统显示「此位置超出空间或离墙距离不足」。`rotateFurnitureGroup` 现将该场景翻译为可操作文案「旋转后座椅一侧需要 560mm 净空：当前朝向会贴近墙体，请先把家具拖离墙面或换个位置再旋转」，显示在画布底部提示条。验证：`pnpm build`、e2e:layout-planning 通过；复现脚本实测被拒桌子返回新文案；e2e-multi-furniture 在 stash 基线同样启动即失败，为既有问题与本次无关。

2026-10-26 确认排版阻塞原因明示：按用户反馈（已排版但确认失败且无原因说明），`store.layoutConfirmProblem` 返回具体阻塞原因——越界/重叠/禁放区冲突（细分到「家具压占通道」「椅子活动区被占用」等）、目标人数不足（「目标 N 人，当前仅 M 座」）；排版侧栏在「确认当前排版」按钮上方实时显示「暂不能确认：<原因>」（`data-testid="confirm-problem"`），点击确认时弹同一具体文案，替代原笼统提示。复现结论：矩形 4043×9142 + L 型屏风卡位单排 + 通道的几何本身可通过确认，用户场景大概率为通道压占或目标人数不足，现可直接看到原因。验证：`pnpm build`、e2e-aisle-channels（新增步骤 12：目标不足/压占通道文案与解除后确认；步骤 6 更新为具体文案）、test:layout-planning、test:layout-channels、e2e:layout-planning、MOCK smoke 通过；侧栏提示截图人工核对通过。

2026-10-26 LAYOUT-038 椅背对背通行净宽：净宽口径定稿为 2×拉椅预留+500mm 通行（默认 1300mm，策略值）；planOfficeFurniture 配对模式自动加宽（faceToFace 组内间隔、backToBack 组间排距），扁空间放不下自然减排；样式参考排布（adaptive 预设）间距按素材固定不加宽、低于净宽只给黄级提示（035 分级体系，`chair-back-gap` 条目说明原因与数值）；手动调小「图例组间净距」触发同级提示；确认校验不纳入。`pnpm build`、`test:layout-planning`（新增加宽/减排/提示用例）、`e2e:layout-planning`（新增手动调距提示断言）、五个排版相关 e2e 回归、smoke、workflows、`git diff --check` 通过；后端零改动、真实集成验收未执行，见[任务记录](tasks/LAYOUT-038-chair-back-passage.md)。

2026-10-26 LAYOUT-035 校核预警分级与修改建议：分级口径定稿（红=会被确认/应用拒绝的硬冲突，含方案无法排出与座位不足；黄=低于策略阈值，含通道宽度<900mm、入口未衔接/截断、人均面积<2.0㎡/座、边缘补位；info=未核验与现场核验说明），黄/红附修改建议；023 通道宽度与 029 入口联动提示迁入统一预警块（保留旧 testid），座位摘要「尚缺」迁入红级条目，proposal.warnings 首次在面板可见；新增人均面积校核（净面积/座位，策略值）。顺带修复侧栏统计区溢出遮盖点击（候选/预警块加 max-h 内部滚动，smoke 复现）。`pnpm build`、`test:layout-planning`（新增分级用例）、`e2e:layout-planning`/`e2e:aisle-channels`、auto-layout/meeting/adaptive/proposal-layout 回归、smoke、workflows、`git diff --check` 通过；后端零改动、真实集成验收未执行，见[任务记录](tasks/LAYOUT-035-warning-levels-and-advice.md)。

2026-10-26 LAYOUT-034 多方案候选评分对比：排版引擎返回 Top 3 候选（课桌式网格暴露 auto 内部朝向/对齐变体、会议沿用尺寸×朝向×位置枚举，签名去重），评分口径定稿为目标达成单因子（1000 分/座封顶于目标、超出 1 分/座，并列保持生成顺序，默认方案不漂移），利用率/人均余量仅展示；面板候选卡片点击切换预览（不落库）、按家具签名跟随选中、应用携带候选索引走既有失效链路。`pnpm build`、`test:layout-planning`（新增评分/去重/排序/指标用例）、`e2e:layout-planning`（新增卡片切换/应用断言）及 auto-layout/meeting/adaptive/aisle-channels/proposal-layout 回归、smoke、workflows、`git diff --check` 通过；顺带修复 e2e-proposal-layout 缺 auth 模拟的既有缺口；后端零改动、真实集成验收未执行，见[任务记录](tasks/LAYOUT-034-candidate-scheme-comparison.md)。

2026-10-26 外部参考盘点与新任务卡：按用户提供的 Kimi 分享链接（培训空间自动布局原型 V1–V6 会话）逐项比对 RSDP 现状，产出[差距分析](../docs/references/kimi-training-layout-tool-gap-analysis.md)（标注外部参考、非目标契约，其数值均为对方策略值）。已覆盖：通道系统（021–029 语义超出原型）、门洞避让、椅子占位、目标人数校核。据此立卡：LAYOUT-032 U 型/回字型、LAYOUT-033 剧院式纯椅排、LAYOUT-034 多方案候选评分对比、LAYOUT-035 校核预警分级与修改建议（含人均面积）、LAYOUT-036 求解模式扩展、LAYOUT-037 宽桌双侧坐人、LAYOUT-038 椅背通行净宽自动加宽；弧形/阶梯直排并入 LAYOUT-031（暂缓）；讲台朝向、主席台产品类型、组合会议桌、线条图导出需业务确认后再立卡。纯文档变更，无代码改动。

2026-10-24 GEOM-013 入口与禁放区统一为建筑约束：按用户确认方案，排版面板「入口与禁放区」改为只读摘要（名称+毫米尺寸）+「返回空间核对标注」跳转（自动选中并聚焦当前空间）；旧 `layoutPreferences.exclusions` 加载时迁移为 NO_PLACEMENT obstacle（保留稳定 ID 与命名，新增 `SpatialObstacle.label`），`zoneLayoutExclusions` 去掉 legacy 分支，预览层 exclusions 渲染移除；设计页常显约束红/蓝虚线，修复“看不到效果”。`pnpm build`、`test:layout-planning`、`e2e:space-obstacles`/`e2e:layout-planning`/`e2e:space-review`/`e2e:annotations`、mvn 191 项（188 通过/3 跳过）与 `git diff --check` 通过；截图人工核对通过；后端零改动，真实集成验收未执行，见[任务记录](tasks/GEOM-013-unify-exclusions-into-obstacles.md)。

2026-10-24 GEOM-012 画布标注可读性与编辑：按用户确认方案，便签位置仍使用世界坐标，显示按缩放反向补偿，保持约 220px 宽和 14px 屏幕字号；接入双击/选中操作栏编辑、完成/取消、删除及撤销，保留空间归属和刷新恢复。`pnpm build`、`pnpm e2e:annotations`（API 全模拟）及 `git diff --check` 通过，专项截图已人工核对；未执行真实后端集成或完整业务验收，见[任务记录](tasks/GEOM-012-readable-annotation-editing.md)。

2026-10-23 通道编辑卡跟随通道位置：按用户反馈，LAYOUT-024 的通道浮动编辑卡原固定在画布顶部居中，改为跟随选中通道条带——世界坐标经相机/旋转换算屏幕位置（含位置/宽度拖动预览），优先放条带右侧（横向放下侧），不足换边或选余量大侧贴边，钳制在画布窗口内。e2e-aisle-channels 步骤 5.7 增补相邻与钳制断言并通过；build 通过；宽屏截图人工核对条带旁 12px 相邻。另补记：4b29a6a 遗漏的侧边栏「手动布局」删除已在 1945def 补提交（并行会话还原导致空暂存）。

2026-10-23 LAYOUT-029 通道与入口/疏散联动提示：入口数据盘点结论——识别层（视觉/CAD）不产出门/开口、openings 契约层恒空，唯一入口代理为人工标注的门洞净空障碍。新增纯函数 `channelEgressHints`（utils/channelEgress.ts）：通道端头 600mm 缓冲内未接到门洞净空提示"未衔接入口"；端头到门洞的衔接走廊被家具/禁放区挤至净宽不足 600mm 提示截断；未标注门洞的空间只提示未核验。严格级别按用户定稿为**提示不拦截**（排版面板通道区 amber 文案），后端核验挂点不接入（无 warnings 通道，偏差记录于任务卡）；阈值均为策略值非规范。验证：`pnpm build`、`test:layout-channels` 新增 029 用例、通道专项 e2e 步骤 12、三组排版回归与 smoke（自建 3013 端口）通过，见[任务记录](tasks/LAYOUT-029-channel-egress-linkage.md)。

2026-10-23 页脚按钮阻塞弹出提示：按用户反馈（未校准时「生成空间模板」「进入家具排版」只禁用无说明；且要求弹出提示而非旁侧文字），两按钮改为 `aria-disabled` 灰化但可点击（`data-testid="template-workbench"/"advance-layout"`），点击时在画布中央弹出 toast 告知原因与下一步——未校准提示「图纸比例待校准，请先用工具条『两点校准』确认图纸尺寸比例」，校准中/描边中/约束编辑中分别给出对应引导；无阻塞时正常进入。e2e:space-review 增补灰化、点击弹 toast、不跳转/不开模板断言并通过；build、smoke、workflows 通过；toast 截图人工核对通过。

2026-10-23 LAYOUT-028 通道端点留断：通道新增 `startMm`/`endMm`（世界毫米，缺省贯通、旧数据无需迁移），与「仅从二排起」按交集收窄走向跨度；渲染、压占确认（前端 confirmedLayoutProblem + 服务端 channelBands 同步语义与测试）按留断范围生效，编辑卡与排版面板均可数值编辑（空=贯通）。定稿：fromSecondRow 保留独立动态字段不迁移；横向不做对称布尔（列轴无"首块"语义，用端点数值表达）；自动排版切段仍按未留断全轴禁放带（绕过端点需二维装箱，留作后续评估）。验证：`pnpm build`、`test:layout-channels`/`test:layout-planning`、mvn 191 通过（新增端点用例）、通道专项 e2e 步骤 11、smoke（自建 3012 端口）通过，见[任务记录](tasks/LAYOUT-028-channel-endpoint-breaks.md)。真实提交链路集成验证未执行（同 LAYOUT-022 记录）。

2026-10-23 LAYOUT-027 通道多边形裁剪：`clipRectToRingRects`（扫描线分段纯函数）把通道禁放带按房间多边形裁剪——凹形空间条带不再画出缺角，一条通道可输出多段矩形参与渲染/压占校验/避障；矩形空间输出与现状逐值一致。排版切段仍按未裁剪全轴禁放带（桌列不跨通道线）；服务端核验无需改动（确认家具先强制在轮廓内，交集判定等价）。验证：`pnpm build`、新增 `test:layout-channels` 单测、通道专项 e2e 步骤 10（U 形截断/断开断言）、排版回归与 smoke 通过，见[任务记录](tasks/LAYOUT-027-channel-polygon-clipping.md)。顺带修复既有损坏：`test:auto-layout`/`test:reference-layouts` 加载器未别名 layoutChannels 传递依赖（自 a3f5278 起无法运行）；`test:design-corrections` 仍因 `./obstacles` 未别名失败（与本任务无关，未修）。

2026-10-23 一键旋转 90°：按用户要求，选择工具条旋转表单新增「旋转 90°」按钮（`data-testid="rotate-90"`）——显式动作点击即应用（绕质心顺时针 90°，丢弃未提交的角度预览，可撤销），与角度输入的 Enter/应用语义并存。e2e:space-review 增补一键 90° 逐顶点比对与撤销断言并通过；build、smoke 通过；工具条与 U 形旋转结果截图人工核对通过。

2026-10-23 旋转交互定稿：按用户明确，**仅 Enter 或「应用」按钮提交旋转**；调整角度时画布即时预览（不落库），点击空白处、选中其他空间、拖动或输入框失焦只放弃预览、不应用，Esc 同样放弃。预览放弃后角度值保留，点「应用」仍可按当前角度提交。e2e:space-review 增补点空白不应用、放弃后「应用」正常提交、Esc 后点击不应用、撤销断言并通过；build、smoke 通过。

2026-10-23 空间旋转实时预览与 Enter 应用：按用户要求，旋转角度输入时画布即时预览旋转结果（渲染层覆盖，复用拖动预览同一 zones 注入通道；dirty 门控避免选中即预览），未应用前存盘几何不变；Enter 或「应用」提交落库，Esc/失焦/切换选中取消预览。e2e:space-review 增补「输入未应用存盘不变」与 Enter 提交断言并通过；build、smoke 通过；U 形 45° 预览截图人工核对且确认 localStorage 未变、Enter 后才写入。

2026-10-23 已画空间支持旋转：按用户要求，总览选择工具条新增「旋转」角度输入（默认 90°，屏幕顺时针为正，±360°），选中带轮廓空间后应用——`store.rotateZone` 绕多边形面积质心旋转（质心为不动点，连续旋转不漂移；存储环 Y 向下，正角即屏幕顺时针，与画区模块旋转约定一致），柱/门洞等建筑约束随轮廓同步旋转，`zoneLayoutProblem` 校验失败不落库；走 `updateObject` 既有失效链路（确认/排版/方案失效、可撤销）。`utils/spatial/geometry.ts` 新增纯函数 `rotateRing`。旋转后矩形不再轴对齐时宽/深数值编辑自动停用（保持异形轮廓）。e2e:space-review 增补六顶点 L 形 30° 逐顶点核对、-30° 回退与撤销断言并通过；smoke 通过；U 形 30°/-30° 截图人工核对通过。

2026-10-23 LAYOUT-026 通道拖动吸附：通道位置拖动复用家具吸附模块（禁放带为吸附矩形，目标=墙边+家具占地边缘+其他通道带边缘），阈值与开关与家具吸附一致（50mm、工具栏"吸附"），参考线走既有 snap-guide 覆盖层；吸附量叠加后再经包围盒钳制。取舍记录：未做"间隙中线"吸附与缩放换算阈值（与家具吸附保持同一手感）。验证：`pnpm build`、通道专项（新增吸附断言）、四组排版回归通过，见[任务记录](tasks/LAYOUT-026-channel-drag-snapping.md)。至此通道补全第二期（选中态/拖柄/吸附）完成。

2026-10-23 LAYOUT-025 通道宽度拖柄：选中通道条带后两端显示恒定屏幕尺寸拖柄，拖 max 边只改宽度、拖 min 边位置与宽度联动（远端固定），净距不变、禁放带不出包围盒（预览即钳制、松手一次提交走 updateZoneChannels 撤销/失效路径）。验证：`pnpm build`、通道专项（新增拖柄换算/远端固定/越界钳制断言）、四组排版回归通过，见[任务记录](tasks/LAYOUT-025-channel-width-handles.md)。

2026-10-23 两点校准取消按钮移至画布右上角：按用户反馈，原居中提示条内的「取消」链接拆出为画布右上角独立「取消校准」按钮（`data-testid="cancel-calibration"`），居中提示条只保留操作指引；校准全程（含已选点待输入时）都可一键取消。验证：`pnpm build`、`pnpm e2e:space-review`、`MOCK_API=1 pnpm e2e:smoke` 通过；校准态截图人工核对按钮位置与点击取消恢复正常。

2026-10-23 空间卡片尺寸溢出适配：按用户反馈，总览左侧空间卡片在超大空间（如 81,500 × 59,800 mm）下尺寸行 nowrap 溢出、挤压改名/删除按钮。卡片两行改为允许换行：尺寸文本 `overflow-wrap:anywhere` 自动折行并加 title 悬浮全文，面积固定 nowrap 不挤掉，空间名超长省略加 title，徽标不收缩。验证：`pnpm build`、`pnpm e2e:space-review`、`MOCK_API=1 pnpm e2e:smoke` 通过；超大+普通双空间卡片截图人工核对通过。

2026-10-23 LAYOUT-024 通道选中态与画布内编辑：设计模式点选通道条带即选中（高亮实线边框+加深斜纹），画布顶部弹出浮动编辑卡（宽度/两侧净距/位置/「仅从二排起」/移除，含 900mm 阈值提示），编辑走 `updateZoneChannels` 同一入口（撤销/失效语义一致）；选中家具或对象、点空白、切换工具、Esc 均取消通道选中，Delete 直接移除选中通道。注：design 模式无属性检查器（右侧为选品面板），按任务卡记录的偏差改用浮动编辑卡。验证：`pnpm build`、通道专项（新增选中断言）、自动排版/规划/自适应/会议回归、`MOCK_API=1 pnpm e2e:smoke`（默认 3001 被旧构建残留实例占用，改用 BASE_URL=3011 对当前构建通过，残留进程未动）通过，见[任务记录](tasks/LAYOUT-024-channel-selection-inspector.md)。

2026-10-23 手动画布常驻返回按钮：按用户反馈，空间核对总览工具条新增「← 返回上传图纸」（`data-testid="back-to-upload"`，在画区 inert 区外，画到一半也可返回），解决手动画图后突然有图纸要上传时无明确回退入口的问题；返回不清空手绘画布，已有手绘空间保留，重新上传识别仍走既有换图/快照保护。验证：`pnpm build`、`pnpm e2e:drawing-entry`（新增返回断言）、`pnpm e2e:space-review`、`MOCK_API=1 pnpm e2e:smoke` 通过；空白态与已画空间态截图人工核对通过。

2026-10-22 LAYOUT-022/023 通道第一期：服务端核验与宽度阈值提示。后端 `OfficeLayoutValidationPolicy.requireConfirmedValid`（saveCanvas 与复核链路既有挂点）新增通道禁放带校验——语义对齐前端 `channelRects`（宽度+2×净距、包围盒裁剪、「仅从二排起」按 firstBlockDepthMm 豁免首排），已确认家具旋转占地压占即拒绝；前端通道宽度低于 900mm 给策略提示（非规范强制，不拦截）。`mvn -f backend/pom.xml test` 190 通过（含新增 4 例通道用例）；前端构建、通道专项与四组排版回归通过；真实数据库集成未测，见[服务端核验](tasks/LAYOUT-022-channel-server-verification.md)、[阈值提示](tasks/LAYOUT-023-channel-width-threshold-hints.md)。

2026-10-22 LAYOUT-021 通道系统与补全路线：横/纵向通道成为排版约束兼画布对象——存于 `layoutPreferences.channels` 随画布 JSON 持久化，画布拖动定位（钳制在空间包围盒内、预览与提交同步不越界）、面板编辑宽度与「两侧净距」（clearanceMm，禁放带按 宽度+2×净距），纵向通道可「仅从二排起」保持首排完整（首排深度随实例保存供确认豁免）；课桌式网格原生切段分列/分排，其他排布把通道作硬阻挡；确认校验家具（旋转占地）不得压占通道，通道增删改使本空间确认失效。构建、通道专项 UI mock（分列/二排起/净距/钳制/拖动提交/确认拦截/横向/撤销/刷新）与自动排版、规划、自适应、会议四组回归通过，详见[任务记录](tasks/LAYOUT-021-canvas-aisle-channels.md)。注：本任务原编号 LAYOUT-020，因与边缘补位任务撞号改记为 LAYOUT-021。通道补全路线已立卡：LAYOUT-022 服务端核验、LAYOUT-023 宽度阈值提示（本期已完成，见上条）；待启动：LAYOUT-024 选中态与检查器、LAYOUT-025 宽度拖柄、LAYOUT-026 拖动吸附、LAYOUT-027 多边形裁剪、LAYOUT-028 端点留断、LAYOUT-029 入口疏散联动、LAYOUT-030 效果图呈现、LAYOUT-031 弧形布局与斜向通道（暂缓）。

2026-10-22 删除手动布局沙盒、新增手动画图入口：按用户要求移除侧边栏「手动布局」与 `/manual-canvas` 沙盒页（页面、ManualCanvas 组件、manualCanvas store、专用相机及 `sampleManualLayout` 删除；共享家具模板/图例类型保留），上传页新增「手动画图」——无图纸从空白毫米画布开始（空状态另有「没有图纸？手动画图」），已有内容先确认，确认后 `store.startHandDrawing` 清空图纸/识别/空间（几何可撤销）并进入空间总览，沿用「画新空间」工具绘制。验证：`pnpm build`、`MOCK_API=1 pnpm e2e:smoke`（独立端口）、`pnpm e2e:space-review`、`pnpm e2e:drawing-entry`（新增手动画图断言）通过；`pnpm e2e:furniture-modules` 在基线同样超时为既有问题，详见[任务记录](tasks/WORKSPACE-002-hand-drawing-entry.md)。

2026-10-22 画区旋转：按用户要求，形状模块（矩形/L 形/U 形）新增旋转角度输入——拖出包围盒后绕中心按角度旋转，预览实时跟随；端点先取整到 100mm 再旋转以保持直角，角度在屏幕上顺时针为正（毫米场景 Y 向上自动取反）。逐点描不受影响。e2e:space-review 增补 90° 旋转宽深互换断言（用同相机未旋转 L 形推导像素比例，含取整容差）并通过；smoke、drawing-entry 复跑通过。

2026-10-22 画布名称标签快捷编辑：按用户要求，空间总览中选中空间的名称标签可直接点击，弹出就地编辑（名称/用途/矩形空间的宽与进深），保存走 `updateObject`/`resizeZoneByMm` 既有校验与联动；相机平移缩放、切换工具、切换选中、Esc、点击画布均自动关闭编辑器。仅选中且选择工具下的标签可点（`SpatialCanvas` 新增 spaceLabel 事件并阻止冒泡，避免误触发拖动），其余标签保持只读不挡交互。e2e:space-review 增补标签编辑断言（改名/改用途/改宽度联动轮廓）并通过；smoke、drawing-entry 复跑通过。

2026-10-22 空间改名全覆盖：按用户要求，所有空间在任意环节均可重命名——空间总览右侧属性面板（受控草稿输入）、总览左侧空间列表（卡片「改名」按钮行内编辑，Enter/失焦保存、Esc 取消）、家具排版侧栏（当前空间名点击即改）。改名只更新名称，不触发轮廓/确认失效。e2e:space-review 增补三处改名断言并通过；smoke、drawing-entry 复跑通过。

2026-10-22 画区形状模块追加：按用户反馈，「画新空间」不再只能逐点描——工具条提供矩形/L 形/U 形模块，拖出包围盒一次生成轮廓（毫米场景自动取整 100mm），逐点描保留给沿墙精描；生成后可编辑轮廓微调。`sketchShapePolygon` 纯函数落在 `utils/spatial/geometry.ts`；修复联调发现的拖框坐标类型错误（元组误作对象）。e2e:space-review 增补模块拖拽/逐点描/取整断言并通过；smoke、drawing-entry 复跑通过。

2026-10-22 空间设计内联手动画区：按用户要求把手动布局并入空间设计——`SpaceReview` 新增「画新空间」工具（形状模块拖拽/逐点描、校验、可撤销），无图纸空白画布直接毫米建空间（默认 12m×8m 视野）、未校准底图按源单位记录随校准换算、已校准场景按世界毫米存储（Y 轴约定与描边一致）；空状态与缺底图遮罩改为画区入口；设计页头部跳转独立沙盒页的「手动布局」链接已移除（`/manual-canvas` 页面与侧边栏入口保留）。store 新增 `addDrawnZone`，来源标记 MANUAL/user_annotation/manual_geometry。验证：`pnpm build`、`pnpm e2e:space-review`、`MOCK_API=1 pnpm e2e:smoke`（补 `/api/auth/me` mock 后通过）、`pnpm e2e:drawing-entry` 通过；`pnpm e2e:workflows` 商品页超时经 stash 基线复测为既有环境问题，与本次改动无关。

2026-10-22 本地登录 401 追修：用户反馈登录成功却被弹回 /login、`/api/auth/me` 恒 401。定位为 IDEA 直接启动的后端不带启动脚本中的 `RSDP_AUTH_ENABLED` 等环境变量，`rsdp.auth.enabled` 回落 false，`checkSession` 直接返回匿名（登录接口不校验该开关，故出现"登录写库成功但 me 永远 401"）。已将 `RSDP_AUTH_ENABLED/SECRET/BOOTSTRAP_*` 补入根目录 `.env`（spring.config.import 自动读取，与启动方式解耦），并用无环境变量的临时实例实测：无 Cookie 401、带会话 Cookie 200。

2026-10-22 本地识别配置追修与预览图修复：用户本地图片/PDF 识别报"请求或模型地址无效"（百炼 HTTP 404），实测根目录 `.env` 密钥对 `qwen3-vl-max` 返回 404 `model_not_found`、`qwen3-vl-plus` 最小对话探测 200；`.env` 的 `RSDP_VISION_MODEL` 已改为 `qwen3-vl-plus` 并重启本地后端，用户图纸的业务级重新识别待用户重试，不据此扩大识别精度验收。同会话修复上传页/画布入口预览图裂图：库存绝对 `previewUrl` 跨入口不可达，改经 `sameOriginAssetUrl` 同源化（已随 `327233c` 提交）。

2026-10-22 Jenkins 拉取失败修复：连续构建在 git fetch 阶段失败（服务器直连 GitHub 不稳定；root 早有 ghfast.top 镜像改写而 jenkins 用户没有）。已为 jenkins 用户配置同样规则并实测通过；另完成商品/预览图片 HTTPS 混合内容修复（`abb309e`）与图纸预览修复（`327233c`），待 DEPLOY 发布上线。

2026-10-22 LAYOUT-020 边缘补位：针对"空间排不下时不会像参考方案灵活调整"的反馈，自适应排版改为两阶段填充——主参考单元网格不变，边缘余量沿墙单件补位（座位朝内），完整单元放不下时降级为沿墙补位起步方案；规则版本 `2026-10-edge-fill-v7`，旧布局需显式重新应用。构建、自适应/规划等六组纯函数测试、参考图例/自适应/自动排版/规划/模块选择/流程 UI mock 通过，已人工核查补位截图，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)。

2026-10-22 排版细节修正：直线桌/一字屏风卡位座席线稿靠背改为远离桌子一侧；修复删除选中模块/清空排版后画布仍以半透明虚框显示待应用预览的问题——手动删除/清空会暂停当前空间的待应用预览（可重新勾选恢复），并修复清空排版需两次撤销的冗余快照。构建与十二组 UI mock/纯函数回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记。

2026-10-22 待应用预览追修：进入单空间设计不再自动显示预览（选择模块/排布或勾选才出现），删除/清空/移动/逐件添加即暂停当前空间预览（可重新勾选恢复），切换模块预览时隐藏将被替换的自动组避免重叠的预览机制沿用同一入口。构建与全部排版相关 UI mock/纯函数/冒烟回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记三、四。

2026-10-22 预览幽灵修复：应用方案后手动移动家具，原位置不再留下待应用预览虚框——手动编辑标记（lastManualFurnitureEdit）扩展到单件/整组移动与逐件添加，触发即暂停当前空间预览，可重新勾选。构建与全部排版回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记四。

2026-10-22 排版正确性追修：补位新增座椅区约束（一字类椅子伸出 560mm，过浅余量不再补位、椅子不再重叠），主网格与补位均校验座椅区不出房间轮廓，补位座位前方保留 max(座椅伸出, 组间净距) 净空——修复一字单排椅子画出左墙、L 型单排底部 152mm 假过道。构建与全部排版相关回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记五。

2026-10-22 方向性离墙：屏风/桌板侧可靠墙、离墙距离只保留座位一侧（max(离墙, 座椅伸出)），手动放置/确认核验与方案复核同步放开，同总数优先主网格更完整的候选；侧栏标注"离墙距离（座位侧）"。构建与全部排版回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记六。

2026-10-22 座位朝墙留过道：L/U 卡位座位区按转角两边（含镜像）校验，座位朝墙净空提升为 max(离墙, 组间过道 900, 座椅伸出)；手动放置/确认保持宽松，严格过道仅自动规划执行。构建与全部排版回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记七。

2026-10-22 手工排布吸附：拖动与逐件添加 50mm 内吸附墙面和其他模块（贴合/对齐取最近），工具栏"吸附"开关默认开，吸附引导线、逐次撤销；新 test:furniture-snap 专项。构建与全部排版回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记八。

2026-10-22 选中家具操作补齐：画布选中工具栏新增旋转 90°/水平镜像（单选多选均生效，R 键旋转），旋转按新占地重新校验越界/重叠/座椅区，操作暂停预览、使确认失效、各一次撤销。构建与全部排版回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记九。

2026-10-22 切换模块预览不再重叠：待应用预览显示期间隐藏将被替换的自动组家具（数据不删、应用时才真正替换），画布直接呈现"先清空再展示"的效果。构建与全部排版回归通过，见[任务记录](tasks/LAYOUT-020-edge-fill-layout.md)补记十。
2026-10-21 HTTPS 入口启用：用户提供的阿里云 DV 证书（覆盖 rooom.vip/www.rooom.vip，至 2027-01-16）已部署到 443；原静态站保留，`https://rooom.vip/office/` 代理应用，Cookie 恢复 Secure，真实 DNS 全流程复测通过。HTTP 80/8081 入口按用户要求保留，未做 80→443 跳转；证书到期需手动续换。

2026-10-21 域名 DNS 切换完成：`rooom.vip` 旧 A 记录 `120.77.15.115` 已删除（此前双 A 轮询导致旧服务器 301 跳 `https://www.rooom.vip`，静态资源跨源失败）。权威与主流递归实测只剩本实例，`http://rooom.vip/office/` 真实 DNS 全流程复测通过；`www` 仍指旧服务器按需处理，个别递归 TTL 残留为过渡现象。

2026-10-21 测试产物清理：按用户要求 e2e 脚本不再生成截图（space-review/space-template/dimension-calibration/workflows/render-preview/drawing-entry 及两个公网复测脚本），`output/` 与 `frontend/screenshots/` 已删除并加入 .gitignore。顺带修复三个被合并变更遗留下来的 UI 回归：space-review/dimension-calibration/workflows 补 auth mock，workflows 适配商品页 20 条分页、详情改路由页、导入改预览/校验/确认三段接口；import.vue 结果到达后清除离开守卫残留提示。build、drawing-entry、templates、render-preview、dimensions、space-review、workflows 及两个公网复测全部通过。

2026-10-21 Jenkins 改造按用户决定从简：曾完成 CI/CD 双任务拆分方案（本地验证后已还原），最终保留现有单一 `rsdp-office` 任务与 `DEPLOY=false` 默认只构建、手动勾选才发布的流程，Jenkinsfile 与 deploy.sh 均不改动；仅补 `deploy/.env.example` 子路径端口示例。现有流程已满足：SCM 轮询自动测试构建、测试失败不进入部署、部署仅限当前 origin/main、健康检查失败即任务失败。

2026-10-20 域名子路径入口：[DEPLOY-004](tasks/DEPLOY-004-domain-subpath.md) 已实现 `http://rooom.vip/office/`。新增 `frontend-office` 双基座容器与 80 站点 `/office/` 代理，IP 8081 与原站点不受影响；识别绝对资源地址跨入口 401 由前端同源化修复，新识别经 `X-Forwarded-Prefix` 落子路径。强制解析公网复测（登录/文件选择/云端画布/底图/退出）与 8081 回归通过；DNS 旧 A 记录 `120.77.15.115` 待用户删除后域名正式生效。

2026-10-20 公网识别配置追修：用户公网识别 9.png 失败，定位为服务器百炼密钥未开通 `qwen3-vl-max`（404 model_not_found）且 `RSDP_RENDER_API_KEY` 迁移值无效（401）。服务器 `.env` 已改 `qwen3-vl-plus` 并回退生图密钥，仅重建后端容器；plus 对话探测、`qwen-image-3.0` 提交/轮询实测通过（见 [DEPLOY-002](tasks/DEPLOY-002-public-http.md) 追修记录与[模型配置](vision-configuration.md)）。本地密钥继续用 `qwen3-vl-max`。用户图纸的公网重新识别待用户重试验证。

2026-10-20 HTTP 上传追修：[DEPLOY-003](tasks/DEPLOY-003-http-uuid.md) 已复现公网 HTTP 缺少 `crypto.randomUUID` 导致文件选择失败。五处 UUID 调用统一增加 getRandomValues 回退；单元检查、前端构建及禁用 randomUUID 的图纸/模板/效果预览三项 UI 回归通过。已仅构建并发布前端镜像 `956c41117698-httpuuid`（其余三服务不动），公网真实登录复测文件选择生成 v4 UUID 通过，未触发识别；401 与此错误独立核对，用户最新登录日志为 200。

2026-10-20 公网部署追加：[DEPLOY-002](tasks/DEPLOY-002-public-http.md) 已以 `956c41117698` 镜像运行真实 PostgreSQL/CAD/Java/前端，备份、迁移、四服务健康检查通过。按用户选择使用 HTTP 8081，安全组放行后，公网 IP 的真实浏览器登录、商品页、画布和退出失效通过。入口为 `http://101.200.81.123:8081/`；`rooom.vip` 仍有旧 IP `120.77.15.115`，域名稳定性待删除旧 A 记录后复核。未配置 `/office/` 或 HTTPS，未迁移本地业务数据，未扩大真实识别/排版业务验收。

2026-10-20 Jenkins 启动追修：[DEPLOY-001](tasks/DEPLOY-001-jenkins-server-env.md) 已定位 `No such DSL method 'pipeline'` 为声明式插件缺失 `joda-time-api` 依赖。补装官方插件、校验 SHA256 并重启后，实际第 3 次 Jenkins 构建（main `956c411`）为 SUCCESS：预检、180 项测试（177 通过、3 跳过）、JUnit 报告发布及三个镜像构建通过。`DEPLOY=false`，部署阶段 skipped；SCM 轮询和默认参数保留。未修改流水线代码或正式应用，正式发布与 HTTPS 仍待验证。

2026-10-20 追加：[DEPLOY-001](tasks/DEPLOY-001-jenkins-server-env.md) 的 Jenkinsfile 与云服务器 `.env` 配置已交付。独立生产 Compose、前端容器及持久目录/数据库备份/显式 Spatial 迁移入口已编码；服务器 `.env` 为 `root:jenkins 0640`，Jenkins 用户预检通过。前端 build/同源静态生成、本地 clean Java 与 Linux 镜像 Java（各 163 通过、3 跳过）、三个服务器镜像构建、隔离 mock 后端的容器代理核对及文档/差异检查通过。Docker Hub 超时通过导入官方基础镜像缓存完成本轮构建，未更改全局网络配置；尚未推送、运行实际 SCM 流水线、部署正式服务或切换公网 HTTPS。
2026-10-26：[WORKSPACE-003](tasks/WORKSPACE-003-project-floors.md) 已实现创建项目、楼层规划与添加、项目/楼层改名、项目/楼层折叠切换、客户需求备注及分层上传/草稿/识别隔离；顶部项目创建直接打开弹窗。前端构建、项目楼层专项、上传入口、空间核对、MOCK 冒烟及完整 UI 工作流通过；Java 161 项中 158 通过、3 项可选数据库集成跳过。真实数据库迁移和真实两层上传集成尚未执行，详见任务记录。

2026-10-17 提交前复核：当前识别/上传/空间核对版本的 `pnpm build`、`pnpm test:design-corrections`、`pnpm e2e:recognition-progress`、`pnpm e2e:drawing-entry`、`pnpm e2e:space-review` 全部通过；三项 UI 使用隔离预览与模拟 API。后端沿用本轮 RECOG-015 的 clean test 149 通过/3 跳过记录。未新增真实模型调用，不扩大识别边界精度或业务验收结论。

2026-10-17 追加：[RECOG-015](tasks/RECOG-015-remove-unused-segformer.md) 清理完成。已删除未启用的 SegFormer 服务及 Java 接入、容器和环境配置，保留 Qwen 候选与 Java 栅格墙线核查；Java clean test 149 通过/3 跳过，Compose、文档及差异检查通过。本地后端已重启且健康检查 UP，历史分析可读取。

2026-10-17 追加：[RECOG-014](tasks/RECOG-014-space-completeness-recovery.md) 完整性回退已修复。8.png 两次真实响应回放均恢复 22 命名候选，补齐主请求 polygon 与两种错误坐标编码；保守墙线核查防止茶室吞并楼梯。151 Java 通过、3 跳过，真实响应 UI 回放及 mock 冒烟通过。8082 已重启，真实上传 API 新任务 FPA-6D94153D 已完成，21 命名候选、无轮廓格式过滤；21 项真实 API 画布回放通过，旧画布保留；候选边界仍偏差，精度未验收。RECOG-013 的其他图验证不能覆盖本图验收。

更新日期：2026-10-19。本轮将远程主分支 `4003ece` 快进合入当前 `develop`，保留本地空间、识别、上传和排版改动；状态按下表和各任务文件记录，旧任务各自保留历史基线。
本轮新增 [AUTH-001](tasks/AUTH-001-user-login.md)：数据库用户登录已编码，密码保存为 PBKDF2 加盐哈希，前端登录页使用 HttpOnly 会话，后端拦截 `/api/v1/**`。首个用户由部署环境变量引导创建。2026-10-20 补齐 `/api/auth/**` CORS 映射并把前端登录跳转改为全局路由中间件后，本地真实环境核对通过：构建、Java 154 项、匿名 401/错误密码/禁用用户拒绝、会话保持与退出失效、Playwright 真实接口端到端 8 项；正式环境数据库迁移、公网 HTTPS 和业务验收尚待执行。
2026-10-20 追加：[AUTH-002](tasks/AUTH-002-session-hardening.md) 登录加固已完成并本地验证。失败限流（2 次后验证码、5 次锁 15 分钟）、图形验证码、记住我（30 天）、滑动续期、退出即吊销；会话落库 `office_user_session` 支持多实例共享。Java 160 通过/3 跳过、构建及真实环境 Playwright 验证通过；限流计数为单实例内存、公网 HTTPS 待部署。
既有功能状态主要依据源码审阅；CAT-002 已运行 Java 测试、真实工作簿解析测试及前端构建。用户正式导入与补入后，当前数据库有 211 个商品、220 个规格；`16FMT001` 的图片说明不符问题已编码处理，用户补图及完整业务验收仍待验证。
功能状态以各任务记录为准。Qwen 接入已运行 Java 测试、前端构建及上传页模拟接口验证；本轮 RECOG-003 对一张真实 PNG 调用百炼并持久化尺寸候选，尚未完成跨图纸识别质量或真实 CAD 验收。
本轮 [GEOM-003 空间核对工作台](tasks/GEOM-003-space-review-workbench.md) 已接入实际 `/canvas` 路径，构建、专项/冒烟模拟回归与 Java 24 项测试通过；既有全工作流测试在商品详情的过时选择器处失败，未声称全部 UI 检查通过。
本轮 [FLOW-002](tasks/FLOW-002-advisory-space-review.md) 按用户最新要求取消逐空间确认门槛，复核只提示；后续任务不再沿用旧文档的全空间确认前置。其他已有代码按各任务记录标注部分实现或已编码待验证，文档验收单独记录。

## 1. 状态含义

| 状态 | 含义 |
| --- | --- |
| 待开始 | 需求已记录，尚未启动该任务 |
| 进行中 | 正在实现或检查，有明确下一步 |
| 部分实现 | 已有相关代码，但目标范围仍有缺口 |
| 已编码待验证 | 任务范围已编码，实际验证尚不完整 |
| 已验收 | 任务标准实际通过，并附环境、版本与证据 |
| 阻塞 | 明确缺少必要条件，说明解除条件 |

演示是数据/实现来源，不是完成状态。项目总体不填无统计依据的完成百分比。

## 2. 功能与工作项

| ID | 工作项 | 当前状态与证据 | 剩余工作/验收 | 优先级 |
| --- | --- | --- | --- | --- |
| UPLOAD-001 | 单张图纸上传与更换 | 已实现并通过专项验证；构建、单图上传/空间回归/冒烟 mock、Java 115 项通过；补充旧 store 实例下的真实 Nuxt 热更新上传回归通过，见[任务记录](tasks/UPLOAD-001-single-drawing.md) | 后端校验待用户启动新版 Java 生效；真实上传识别完整集成待验收 | P1 |
| UPLOAD-002 | 当前图纸进入对应空间 | 已实现；上传 ID/分析关联、未识别/后台/失败入口隔离、新图模板与家具隔离、编辑/空稿恢复，构建及专项 UI 模拟通过，见[任务记录](tasks/UPLOAD-002-drawing-canvas-handoff.md) | 当前 7.png 的真实识别与用户业务复核待验证；无新表，本次未重启服务或修改真实稿 | P0 |
| WORKSPACE-001 | 删除项目信息及专用存储 | 历史任务已编码并通过专项验证；2026-10-26 最新需求由 WORKSPACE-003 重新引入面向流程的项目/楼层，见[历史记录](tasks/WORKSPACE-001-remove-project-info.md) | 保留历史删表迁移，不恢复旧 office_project；当前模型见 WORKSPACE-003 | — |
| WORKSPACE-003 | 创建项目与多楼层工作区 | 已实现项目/需求/楼层规划、添加楼层、项目与楼层改名、折叠切换、分层上传及草稿/识别/文件隔离；构建、专项与相关 UI mock、Java 161 项（3 跳过）通过，见[任务记录](tasks/WORKSPACE-003-project-floors.md) | 真实 PostgreSQL 迁移、真实两层上传识别与业务复核待验证 | P0 |
| DOC-001 | 需求、规则、规范与进度基线 | 已验收（文档）；本轮新增文档及 README 同步 | 文档检查通过；后续业务任务按对应标准另行验收 | P0 |
| DOC-002 | PDF/PNG 空间编辑首期文档调整 | 已验收（文档）；三份 Spatial 目标文档及项目基线已调整，见 [任务记录](tasks/DOC-002-spatial-canvas-first-phase.md) | 本地链接、JSON 示例、契约一致性及差异检查通过；不代表功能实现 | P0 |
| DOC-003 | 几何、接口/存储、确认失效和真实样本附件 | 已验收（文档/契约结构）；四份附件、API schema/报文及待填样本清单，见 [任务记录](tasks/DOC-003-spatial-contract-attachments.md) | 文档链接、schema 正反用例、一致性检查通过；真实识别/SQL/业务代码未实施 | P0 |
| CAT-001 | 商品入库与可恢复上下架 | Office 提供预览、批量导入、手工录入及列表和详情。商品资料和上下架由 RSDP 主库维护。新商品确认即上架，见 [CAT-007](tasks/CAT-007-publish-on-entry.md) | 确认导入后真实状态回读、上下架与推荐和旧方案联动 | P0 |
| CAT-002 | 系统导入时自动提取内嵌图片 | 已编码待补图验收；普通图、组合图、WPS 图片和合并图片区解析；`16FMT001` 锚定图的说明编码错误已纳入候选，默认不选、需人工勾选；预览可逐行排除图片并选择主图，详见 [CAT-002](tasks/CAT-002-workbook-image-ingest.md) | 用户在原端口复核并补入 `16FMT001` 两张图，核对商品详情、其他冲突图片、重复/失败路径及部署持久存储 | P0 |
| CAT-003 | 供应商商品尺寸与预览适配 | 已编码待完整验收；F 列合并说明、浮点尾数归一、包装字段、图片预览和品类码清理已完成；双宽度拆分形成 220 条规格；用户补入单行失败商品后数据库已有 211 商品、220 规格，详见 [任务记录](tasks/CAT-003-supplier-size-import.md) | 核对缺图商品补图、价格、规格和正式导入结果；完整尺寸推荐另按 RECOMMEND-001 实施 | P0 |
| CAT-005 | 商品大图与悬停放大查看 | 已编码并完成真实商品页面浏览器检查；详情页主图局部放大镜、列表缩略图统一外框内按原图比例完整展示、悬停预览按原图比例展示整图、详情点击全屏完整预览；详情布局与白色图片背景已调整，见 [任务记录](tasks/CAT-005-product-image-gallery.md) | 用户在常用浏览器复核不同宽高比和移动端显示 | P1 |
| CAT-006 | 商品批量审核与一键全部通过 | 已下线，见[历史记录](tasks/CAT-006-product-batch-audit.md) | 商品确认入库流程见 [CAT-007](tasks/CAT-007-publish-on-entry.md) | — |
| RECOG-003 | 图中尺寸与自动比例候选 | 后端候选/确认链路已实现并通过专项验证（48 项 Java、构建、专项 UI 模拟、一次性 DB 确认链路、真实 PNG 候选），见[任务记录](tasks/RECOG-003-dimension-calibration.md)；2026-10-21 按需求移除前端“图中尺寸自动校准”面板，空间核对统一使用两点校准，后端接口保留 | 真实 PNG 候选待用户确认；更多 PNG/PDF 的质量验收，非标准/模糊尺寸仍需人工校准 | P0 |
| RECOG-001 | CAD 真实识别链路 | 已编码待验证；上传页 → Java `/api/v1/cad/parse` → CAD 服务 | 真实办公 DWG/DXF、目标选择、单位、未命名空间和失败路径验收 | P0 |
| RECOG-002 | PDF/PNG 真实识别 | 已接入 Qwen-VL，当前默认切换为 `qwen3-vl-max`，后端环境密钥、PDF 选页渲染、候选/预览适配及明确错误已编码；[接入任务](tasks/RECOG-002-qwen-vl-integration.md) | 真实百炼调用与附件 D 原始自动质量待验收；像素比例校准及人工空稿按 Spatial 任务继续推进 | P0 |
| RECOG-011 | PNG 墙网拓扑识别 | 第一阶段已实现：Qwen 主请求只保留房名/功能语义，封闭空间由墙体候选、房名锚点、门洞有限闭合和连通区域多边形化生成；语义-only 回归通过，见[任务记录](tasks/RECOG-011-png-wall-topology-pipeline.md) | 当前使用 Qwen 初始候选 + Java 栅格墙线核查；斜墙/开放分区和跨图纸真实质量待验收 | P0 |
| RECOG-013 | 语义切换空间丢失修复 | 部分实现；同名部分匹配、主请求文字补位、未命名墙网候选及女卫碎片修复；150 项 Java（147 通过/3 跳过）、构建/UI mock、一次真实模型与修复回放通过，见[任务记录](tasks/RECOG-013-recognition-pipeline-recovery.md) | 新后端重新识别；茶水/洗手边界及跨图纸完整精度验收 | P0 |
| RECOG-012 | SegFormer-B1 墙体分割服务 | 已按用户要求撤销并移除，见[历史记录](tasks/RECOG-012-segformer-wall-segmentation.md)及[清理任务](tasks/RECOG-015-remove-unused-segformer.md) | 不再作为运行依赖或待接入任务 | — |
| RECOG-007 | 底图先行与识别提速 | 已实现后台任务、预览提前发布、两路模型并行、真实阶段/耗时、同图同页同参数标准图缓存；Java 与前端专项模拟回归通过，见[任务记录](tasks/RECOG-007-progressive-recognition.md) | 未重启用户服务；真实模型耗时改善及跨图纸质量待实测；队列/缓存限单 Java 进程 | P0 |
| RECOG-008 | 细双线隔墙与同名房间纠偏 | 部分实现；7.png 真实缓存重放从 0 个增至 9 个封闭轮廓，6 间主管室一一归属；保留 5.png 既有四处恢复，未证实轮廓逐空间降置信，见[任务记录](tasks/RECOG-008-thin-partitions-and-repeated-labels.md) | 茶水/洗手/女卫及开放分区仍未解决；正式上传、完整边界质量及跨图纸验收未完成；旧稿不自动覆盖 | P0 |
| RECOG-009 | 旧稿覆盖与隔间碎片修复 | 部分实现；保护会议室完整来源不被截短旧框覆盖，提供可撤销的来源恢复；两份 7.png 缓存恢复女卫/电梯厅，共 11 个轮廓；构建、纯函数和专项 UI mock 通过，见[任务记录](tasks/RECOG-009-contour-history-and-partitions.md) | 茶水区、洗手间、开放分区/未命名仍未可靠恢复，全图准确要求未完成；新后端、新识别及真实上传验收待执行 | P0 |
| RECOG-010 | 越界输出导致中央办公区丢失 | 已实现失败响应回归；FPA-5C32CDA8 原始中央候选 X=1175 被过滤，V7 恢复中央办公区及六处主管室，保留其他既有墙线恢复，见[任务记录](tasks/RECOG-010-missing-open-office.md) | 正式新识别待新版后端启动；中央邻接功能分界仍为估计，茶水/洗手/未命名与全图准确性未验收 | P0 |
| GEOM-001 | 识别场景与画布准确对应 | 部分实现；新增 `SpatialGeometryService`/`SpatialCalibrationService`、DesignScene 存储与 API，修复 `confirmRooms` 保留 polygon 并按多边形算面积；既有 PNG 记录使用 mock，不能算真实识别验收 | 统一相机/底图尺度、来源/设计副本；后端数据库集成测试；真实样本验证 | P0 |
| GEOM-002 | 无限画布与空间尺寸双向编辑 | 部分实现；新增 `SpatialCanvas.vue`、前端 spatial store、矩形宽深/顶点编辑与面积联动；旧 `CanvasBoard.vue` 仍保留 | 无界世界坐标、L 形/多房间编辑、撤销/重做与恢复、前端 409 冲突合并 | P0 |
| GEOM-003 | 工装平面图空间核对工作台 | 部分实现；实际 `/canvas` 三栏核对、底图/轮廓同变换、毫米编辑/顶点拖动/撤销、图片校准、复核仅提示与前后端排版条件；[专项与模拟证据](tasks/GEOM-003-space-review-workbench.md) | 真实图纸原始质量与人工核对验收、数据库集成、新 DesignScene 确认快照/409 队列；不能以示例当真实验收 | P0 |
| GEOM-004 | 空间模板与布局复用 | 已实现并通过专项验证；57 项 Java、构建、模板/空间/尺寸 UI mock、冒烟、真实 PostgreSQL 创建/读取/幂等通过，见[任务记录](tasks/GEOM-004-space-template.md) | 当前以空间轮廓模板为基础，建筑层/嵌套关系的兼容排版仍按原任务推进；真实识别质量独立验收 | P0 |
| GEOM-005 | 单空间设计视图隔离 | 已实现并通过专项验证；构建、单空间/空间核对/模板 UI mock 及冒烟通过，见[任务记录](tasks/GEOM-005-single-space-view.md) | 只隔离视图，不改变几何/家具归属；真实识别质量与复杂约束排版仍独立推进 | P0 |
| FLOW-002 | 空间复核改为提示 | 已被 FLOW-004 取代（2026-11-06 复核确认改为排版门禁）；未知比例/无效轮廓拦截结论保留；[任务记录](tasks/FLOW-002-advisory-space-review.md) | 提示口径不再适用；当前门槛见 FLOW-004 | — |
| FLOW-004 | 空间复核确认门禁与一键复核 | 已实现并通过专项验证；2026-12-02 起边界重叠从提示升级为阻断并引入 1% 相对容差：重叠面积 ≤ max(0.01 mm², 较小空间面积 × 1%) 视为可接受接触不阻断，超过才列入 failed。复核签发、进入排版门禁与项目清单页确认空间共用同一套跨空间重叠校验；项目清单页失败 toast 显示具体原因并提供"前往空间设计处理"跳转。583 项 Java、构建、空间核对 mock、MOCK 冒烟与 workflows 通过，见[任务记录](tasks/FLOW-004-review-gate-and-batch-confirm.md) | 真实数据库链路、多用户并发与真实识别图纸的业务复核验收未执行；手画空间场景的"总览列表改名"与"画布名称标签"两段 e2e 因手画空间相互重叠与新规则不兼容已临时下线，待干净场景重写 | P0 |
| FLOW-003 | 方案确认工作台 | 已编码首版；参考 PDF 完成楼层→空间类别→具体空间分层、类别折叠、空间切换、真实商品图片/户型图/家具布局/效果预览映射，详情板按截图采用蓝色需求、排版平面效果、合并重复商品的 4 列网格、3 个效果图槽位和黄色客户批注五列布局；移除重复顶部统计卡，详情改为居中弹窗，排版详情复用前一步家具坐标、尺寸、旋转和图例，支持单空间、区域和整体方案确认及页面滚动；`pnpm build` 通过，见[任务记录](tasks/FLOW-003-proposal-confirmation-workbench.md) | 正式方案快照、批注保存和后端核验待接入 | P0 |
| FLOW-001 | 空间/排版/方案确认及版本失效 | 进行中；新增 5 个 DesignScene 路由、保存/校准/确认版本冲突与确认失效，见 [任务记录](tasks/FLOW-001-spatial-confirmation.md) | 幂等回执完整实现、数据库集成测试、端到端闭环用例、全稿删除/关系/质量处理 | P0 |
| LAYOUT-001 | 独立家具排版 | 部分实现；新单位模块复用手动家具图例并使用毫米规格，可不绑定商品；旧商品排版保留兼容 | 完整布局需求模型、异形边界/碰撞/通道校验、人工调整与版本确认 | P1 |
| RECOG-004 | 原图墙线约束 | 已实现并完成当前底图专项核对；封闭区域墙线校正、家具/门洞补线隔离与异常保留，见[任务记录](tasks/RECOG-004-local-wall-contours.md) | 用户更新后端并新识别核对；不覆盖旧稿；待整图/跨样本与正式上传链路验收 | P1 |
| RECOG-005 | 房名定位与同图轮廓继承 | 部分实现；新真实请求下棋牌室自动落到右侧；同项目/同图人工轮廓可在新批次导入继承，Java 108 项、构建、纯函数/UI mock 和真实历史只读查询通过，见[任务记录](tasks/RECOG-005-label-grounding-and-correction-reuse.md) | 开放分区纯模型仍不准确；未完成跨图纸和新后端正式上传完整集成验收，不能将人工继承当自动识别准确率 | P0 |
| RECOG-006 | 玻璃立面办公图轮廓修正 | 部分实现；5.png 九处人工修正已保存至 revision 489，财务室/现有比例/原始识别保留；V4 增补顶部玻璃、短柱及可见门扇闭合，真实缓存重放沿墙接受由 1 个增至 4 个，Java 109 项通过，见[任务记录](tasks/RECOG-006-glazed-office-contours.md) | 开放分区与洗手间仍不能可靠自动闭合；新后端正式上传、跨图纸及用户业务验收未完成；当前人工稿不计自动准确率 | P0 |
| GEOM-008 | 按用户标注修正开放分区 | 本批次棋牌室与开放分区/邻室共十处已修正；校准后保存至 revision 458，保留现有比例 12.098729 mm/px，真实 API 回读及 15 空间几何/无重叠检查通过，见[任务记录](tasks/GEOM-008-annotated-open-zones.md) | 用户刷新后重新生成模板；本次为人工修正，新识别继承逻辑见 RECOG-005 | P1 |
| GEOM-007 | 空间轮廓自由变换 | 已实现，构建、空间核对及自动尺寸专项 UI mock 通过；八点拉伸、等比缩放、平移、单边推拉及取消/撤销，见[任务记录](tasks/GEOM-007-free-contour-transform.md) | UI mock 与真实图纸/数据库验收分别记录 | P1 |
| GEOM-006 | 沿墙轮廓修正 | 已实现，构建、Java 97 项及空间核对 UI mock 通过；完整墙线提示、补转角及重描/退点/取消/撤销见[任务记录](tasks/GEOM-006-wall-contour-correction.md) | 截图中真实房间边界未代替用户修改，真实识别质量待验收 | P1 |
| GEOM-010 | 删除不参与排版的空间 | 已实现并通过构建、专项 UI mock；删除关联内容、撤销、末空间删除后刷新保持空稿及保存状态，见[任务记录](tasks/GEOM-010-delete-spaces.md) | 真实数据库删除链路与用户业务验收待补充 | P1 |
| GEOM-011 | 单空间建筑约束标注与避障 | 已实现人工几何标注首版；单空间聚焦、柱/门洞扇形净空/禁放区、净面积、模板、前后端实际轮廓避障及专项 UI mock 通过，见[任务记录](tasks/GEOM-011-space-obstacles.md) | 不含自动识别和任意多边形；真实数据库与用户原图业务验收待补充 | P1 |
| GEOM-014 | 空间合并与剔除（轮廓布尔） | 已实现并通过构建、布尔纯函数测试与专项 UI mock（合并/剔除/拒绝/撤销），见[任务记录](tasks/GEOM-014-space-merge-subtract.md) | 结果为孔洞/多块按定稿拒绝；真实数据库链路与用户业务验收待补充 | P1 |
| GEOM-015 | 窗与开口标注 | 已实现并通过构建、纯函数测试、专项 UI mock 与后端校验用例，见[任务记录](tasks/GEOM-015-window-openings.md) | 定稿为标注型约束（不扣面积/不避让）；窗台高与窗下品类规则待业务确认；真实数据库链路与用户业务验收待补充 | P1 |
| GEOM-017 | 逐点描交互探索（已完全回退） | 全部改动按用户决策回退至 origin/main 描点行为，见[任务记录](tasks/GEOM-017-sketch-curves.md) | 曲线/橡皮筋需求若重提可参考卡内方案存档 | P3 |
| GEOM-016 | 家具布置区（多布置区） | 已实现（2026-10-30 定稿为多布置区）；绘制/设主/启停/显隐/移动/顶点/删主升主/量测、前后端等价校验、纯函数 14 组与专项 UI mock 通过，见[任务记录](tasks/GEOM-016-layout-boundary.md) | 真实数据库保存回读与真实业务排版验收待补充；C 侧布局引擎联调 | P1 |
| GEOM-018 | 设施/点位标注 | 已实现（2026-10-30 新增）；点/线/占用三型标注、人工净空、不扣净面积不阻断，纯函数 7 组与专项 UI mock 通过，见[任务记录](tasks/GEOM-018-spatial-facilities.md) | 真实数据库链路与业务验收待补充；设施提示接入排版面板属 C 侧 | P1 |
| LAYOUT-002 | 单位模块复用办公家具图例 | 已实现并通过专项验证；28 个图例/9 类同源、毫米规格、画布线稿、构建及专项/模板/单空间 UI mock 和冒烟通过，见[任务记录](tasks/LAYOUT-002-shared-furniture-legend.md) | 图例布局可不绑定商品；复杂约束排版和正式商品匹配独立推进 | P1 |
| LAYOUT-003 | 一键多排与空间利用 | 已实现并通过专项验证；默认横纵多排、可调间距、轮廓/防重叠与参数恢复；构建/算法/专项及模拟回归通过，见[任务记录](tasks/LAYOUT-003-auto-multi-row.md) | 启发式排布不保证全局最优；门窗/通达性与完整服务端方案核验独立推进 | P1 |
| LAYOUT-004 | 自动排版入口与结果反馈 | 已实现并通过专项验证；旧 row/3件恢复后主按钮直接自动多排，当前/预估/实际反馈；构建、专项/图例与 MOCK 冒烟通过，见[任务记录](tasks/LAYOUT-004-apply-auto-layout.md) | 本轮入口与反馈修正；复杂方案与真实业务验收仍独立推进 | P1 |
| LAYOUT-005 | 自定义模块与逐件添加 | 已实现并通过专项验证；本机模块目录、毫米规格/独立快照、点击放置/旋转/拦截/撤销；构建、专项/既有 UI mock 和冒烟通过，见[任务记录](tasks/LAYOUT-005-custom-and-manual-modules.md) | 团队共享目录、自由家具图形和完整建筑约束另行推进；真实服务集成未扩大验收 | P1 |
| LAYOUT-006 | 单位模块删除 | 已实现并通过专项验证；选中按钮/快捷键、确认失效、撤销/刷新与目录独立删除恢复；构建、专项/自定义回归及 MOCK 冒烟通过，见[任务记录](tasks/LAYOUT-006-delete-modules.md) | 只删除当前可见实例，目录删除保留旧家具；真实服务集成不扩大验收 | P1 |
| LAYOUT-007 | 常用排布与间距初值 | 已实现并通过专项验证；默认 0 mm 列间距、左右留缝、面对面/错位排/中间通道及对排中缝，见[任务记录](tasks/LAYOUT-007-arrangement-presets-and-spacing.md) | 真实建筑通道、门窗和服务端方案核验仍按 LAYOUT-001 推进 | P1 |
| LAYOUT-008 | 家具多选与整组操作 | 已实现并通过专项 UI 模拟；Shift/Ctrl 点选、框选、组移/批删、碰撞/越界拒绝及一次撤销，见[任务记录](tasks/LAYOUT-008-multi-furniture-selection.md) | 建筑门窗/通行区域及真实服务业务验收仍按 LAYOUT-001 推进 | P1 |
| LAYOUT-009 | 排版页直接切换空间 | 已实现并通过专项验证；下拉/前后选择、状态计数、URL/刷新、家具与确认保留、逐件放置取消；构建、单空间/自动排版/模板/效果预览 UI mock 通过，见[任务记录](tasks/LAYOUT-009-design-space-switcher.md) | 继续保持单空间隔离；本轮未扩大真实数据库集成或复杂建筑约束验收 | P1 |
| LAYOUT-010 | 产品样式与专用排布规则 | 已编码待验收；图例组合固定列数，L 型对坐为 3×4/12 件、两组间隔 600mm，上排镜像转角并显示座席线稿；新应用写入 v3 规则版本，见[任务记录](tasks/LAYOUT-010-product-style-arrangement-rules.md) | 按用户要求未启动前端，实际界面视觉回归未运行；屏风共享线段、座席活动区和后端确认/推荐样式版本仍待接入 | P1 |
| LAYOUT-011 | 按空间用途分流排版 | 已实现并通过专项验证；会议室默认会议桌和单桌居中，外围 1200mm 预留，开放办公区继续使用职员桌多排，见[任务记录](tasks/LAYOUT-011-space-layout-profiles.md) | 会议桌座席/椅子联动、门口通道和服务端确认仍待实现 | P1 |
| LAYOUT-012 | 排版画布尺寸标注 | 已编码待验证；单空间画布显示空间外接尺寸、模块实际宽深、每排总长及非零排间净距，标注与毫米世界坐标同步，见[任务记录](tasks/LAYOUT-012-layout-dimensions.md) | 缺少 Playwright 浏览器时无法完成视觉回归；墙段逐边和活动区尺寸待后续几何任务 | P1 |
| LAYOUT-013 | 排版面板操作体验 | 已编码待验证；侧栏调整为模块/参数/排布三步导航，尺寸和间距先于排布选择，参数变化会让已应用方案回到待重新应用状态，见[任务记录](tasks/LAYOUT-013-layout-panel-ux.md) | 缺少 Playwright 浏览器时无法完成不同窗口宽度的视觉回归 | P1 |
| LAYOUT-014 | 用途匹配与分组排版 | 已实现并通过构建、算法、专项 UI mock；会议桌椅/目标人数、自动推荐、保留手动家具、入口禁放区、预览与应用一致及撤销，见[任务记录](tasks/LAYOUT-014-layout-planning-review.md) | 连续通道、真实建筑约束与真实服务验收待补；启发式不保证全局最优 | P1 |
| LAYOUT-015 | 严格按四张参考图排布 | 已实现，构建、全部 10 预设坐标/镜像/间距与专项 UI mock 通过；T 型 12 件、C 型 8 件、十字 16 件，座席朝向与整组保留见[任务记录](tasks/LAYOUT-015-exact-reference-presets.md) | 用户实际空间待核对；旧布局需显式重新应用，不静默改写 | P1 |
| LAYOUT-016 | 按场地自适应参考样式 | 已实现，构建、算法与专项 UI mock 通过；样式不变，数量/方向按轮廓与障碍计算，同尺寸矩形测试 6 件上限修正为 36 件，见[任务记录](tasks/LAYOUT-016-space-adaptive-reference-layout.md) | 用户纠正覆盖 LAYOUT-015 固定示例件数；真实建筑与全局最优不扩大验收 | P1 |
| LAYOUT-042 | 应用手动调整后的排版预览 | 已编码待验证；单/组合预览直接提交、硬校验、确认失效与重复提交逻辑清理完成，构建/纯函数及相关 UI mock 通过，见[任务记录](tasks/LAYOUT-042-apply-edited-preview.md) | 真实用户空间的拖动应用与数据库保存回读待业务复核 | P1 |
| RECOMMEND-002 | 单位模块向下兼容尺寸推荐 | 已实现并通过专项验证；精确毫米/三档/旋转、真实 SKU、同规格批量选择与独立快照；Java 97 项、构建、专项及相关 UI mock 通过，见[任务记录](tasks/RECOMMEND-002-module-size-matching.md) | 真实服务集成、品类/结构与整体方案另行验收 | P1 |
| RECOMMEND-001 | 已确认排版后的真实商品推荐 | 部分实现；模块宽深匹配及真实变体选择已按 RECOMMEND-002 落地，旧候选入口仍兼容 | 完整品类/结构与使用约束、方案确认、旧清单失效/复核及真实服务集成 | P1 |
| RENDER-001 | 已确认方案效果图 | 正式已确认商品方案生成仍待开始；独立概念预览见 RENDER-002 | 正式方案条件核验、商品外观资源与精确对应验收 | P2 |
| RENDER-002 | 单空间二维概念效果预览 | 已实现，Java 97 项、构建、专项模拟 UI/冒烟及两次真实百炼生图通过；独立 DB 验证去重、图片保存与修改后历史标记，见[任务记录](tasks/RENDER-002-single-space-preview.md) | 合成布局仅验证真实链路；模型仍可能补充家具/门窗，概念图不替代精确对应验收；完整工作流仍在旧商品详情选择器失败 | P1 |
| RENDER-006 | 白模视角引导的 AI 效果图 | 已实现并通过本地验证（方案 A）；截图校验/幂等哈希/参考图替换/前后端展示，Java 240 项与模拟 UI 回归通过，见[任务记录](tasks/RENDER-006-white-model-guided-render.md) | 真实百炼生图与白模引导 vs 导视图的目检对比未执行 | P1 |
| QA-001 | 分层验证与持续检查 | 部分实现；已有构建、UI E2E、Java/CAD 测试入口 | 增加几何/流程/商品测试和真实集成样本；统一脚本与 CI；处理金样本未执行判定 | 随各项实施 |

P0 是后续设计流程的数据与业务基础；P1 依赖空间与确认基础；P2 依赖确认方案。
优先级是实施顺序，不表示 P2 不在目标范围。

## 3. 关键源码证据

- 商品：[目录接口](../backend/src/main/java/com/rsdp/officeproduct/importer/controller/ProductImportController.java)、[只读目录网关](../backend/src/main/java/com/rsdp/officeproduct/importer/service/RsdpCatalogGateway.java)、[商品页](../frontend/app/pages/products/index.vue)。
- 识别与导入：[上传页](../frontend/app/pages/index.vue)、[API 客户端](../frontend/app/composables/useOfficeApi.ts)、[vision 客户端](../backend/src/main/java/com/rsdp/officeproduct/importer/service/VisionRecognitionClient.java)。
- 当前画布模型：[类型](../frontend/app/types/office.ts)、[空间核对](../frontend/app/components/OfficeCanvas/SpaceReview.vue)、[统一渲染](../frontend/app/components/OfficeCanvas/SpatialCanvas.vue)、[坐标/几何适配](../frontend/app/utils/spatial/review.ts)；单空间排版保留 [CanvasBoard](../frontend/app/components/OfficeCanvas/CanvasBoard.vue)。
- 排版：[算法](../frontend/app/utils/layout.ts)、[排版侧栏](../frontend/app/components/OfficeCanvas/DesignLayoutSidebar.vue)、[商品候选侧栏](../frontend/app/components/OfficeCanvas/DesignSidebar.vue)。
- 测试：[UI 工作流](../frontend/scripts/e2e-workflows.mjs)、[CAD 金样本](../backend/cad-parser/tests/RsdpCadParser.Tests/GoldenFileTests.cs)。

## 4. 当前最需要解决的差距

1. 新增 Spatial Scene 模块已实现统一坐标变换与多边形面积联动，但旧 `CanvasBoard.vue` 与 `pixelToMeter` 仍保留；需逐步迁移或下线旧入口。
2. 后端 DesignScene API 与表已落地，但幂等回执、数据库集成测试、全稿删除/关系/质量处理尚未完成。
3. `/canvas` 已支持多空间/L 形顶点编辑、撤销与本地刷新恢复的模拟回归；仍使用兼容 Office Canvas 保存，完整 DesignScene 写队列、整体确认版本快照和 409 冲突合并 UI 待补齐。
4. 单位模块已可使用未绑定商品的共享家具图例；完整的布局需求、约束校验与商品匹配/版本约束仍需推进。
5. 商品在售状态取自主库。尚需端到端核对上下架后新的推荐和旧方案引用提示。
6. 图片/PDF 已接入 Qwen，未配置密钥明确报错；旧演示记录仍为演示。新候选使用来源像素坐标；自动尺寸校验后仍待用户确认比例，一张真实 PNG 已获得一致参考，跨样本质量未验收。

## 5. 建议执行顺序

用户当前首期重点是 PDF/PNG 解析到可调整的无限画布，见 [Spatial 实施方案](../Spatial_Canvas_Engine_前后端开发实施方案_V1.0.md)。
按四份附件和 schema，先补齐 [GEOM-001](tasks/GEOM-001-scene-canvas-contract.md) 来源/设计与存储，贯通 FLOW-001 的单房间保存/确认闭环；同期启动 RECOG-002 的少量真实样本能力验证，再扩展 GEOM-002 多房间/异形编辑。
空间编辑、校准、撤销/重做与保存恢复均属于首期闭环；fixture 可支持开发，真实 PDF/PNG 识别必须另行验收。
CAT-001 可独立开发；CAD 继续复用已有服务，真实 CAD 统一验收在首期之后推进。
随后完成完整 FLOW-001、LAYOUT-001、RECOMMEND-001，最后 RENDER-001。
每项业务任务同步补 QA-001 对应验证，不把所有验证留到最后。

未排定日期和工期；按任务实际完成与依赖更新，而非提前承诺进度。

## 6. 验收记录

| 任务 | 代码/文档版本 | 环境与验证 | 结论 |
| --- | --- | --- | --- |
| DOC-001 | 基于 `3f8f1eb` 工作区新增规则与开发文档 | 10 个规则/文档文件、60 个本地链接、代码块/换行/空白、业务工作项与 `git diff --check` 检查通过，见任务记录 | 已验收（文档） |
| CAT-002 | 基于 `2413a93` 的本地工作区，见 [任务记录](tasks/CAT-002-workbook-image-ingest.md) | Java 测试、指定真实工作簿解析测试、前端构建与 `git diff --check` 通过；真实服务预览 211 行有效、205 张图，全部跳过确认 0 写入 | 已编码待集成验收；图片目录已由用户清空，旧映射 JSON 仍在 |
| CAT-003 | 本地工作区，见 [任务记录](tasks/CAT-003-supplier-size-import.md) | 2026-10-15 双宽度拆分后 Java 18 项测试（含真实工作簿只读解析）、前端构建和 `git diff --check` 通过；此前 8083 预览和旧 UI 工作流记录见任务文件；本轮未启动服务或运行数据库迁移 | 已编码待正式导入验收；未替用户写入商品 |
| CAT-003 单行失败修复 | 本地工作区，见 [任务记录](tasks/CAT-003-supplier-size-import.md) | 2026-10-15 只读核对数据库日志与商品计数；Java 19 项测试通过，含无图回归测试；未启动服务或代替用户导入 | 已修复空图片更新；待用户重启原服务后补入 `16FMT001` 验证 |
| CAT-002 图片说明不符修复 | 本地工作区，见 [任务记录](tasks/CAT-002-workbook-image-ingest.md) | 2026-10-15 只读核对真实工作簿 A15 图片锚点与说明、商品图片资产；Java 20 项测试通过，含真实工作簿解析；前端构建通过；未启动服务或代替用户补图 | 待用户在原端口勾选两张候选图并仅更新该商品，核对详情 |
| DOC-002 | 2026-10-13 工作区；三份 Spatial 文档及基线同步 | 10 个 Markdown 文件的本地链接/锚点、4 个 JSON 示例、校准示例算术、代码块/空白与 `git diff --check` 通过；业务测试未运行 | 已验收（文档）；功能仍待实现/验证 |
| DOC-003 | 2026-10-14 `2413a93` 工作区；四份开发附件及 schema | 13 个 Markdown/113 个链接，JSON Schema 自检与 20 个正反报文、示例算术、样本 NOT_RUN 标记及差异检查通过；未运行真实识别/迁移/业务测试 | 已验收（文档/结构）；功能尚未实施 |
| GEOM-001/FLOW-001 | 当前工作区；新增 spatial 存储/API、前端画布 | `mvn -f backend/pom.xml test` 通过；`pnpm build`（frontend）通过；数据库集成与端到端闭环用例未运行 | 已编码待验证；未声称已验收 |
| RECOG-002 Qwen 接入 | 2026-10-14 工作区 | Java 20 项测试通过（含新增 10 项 Qwen/图片/PDF 测试）；前端构建、`pnpm e2e:vision` 通过，接口全部模拟 | 请求与适配验证通过；真实百炼调用和识别质量待验收 |
| GEOM-003 空间核对 | 2026-10-14 工作区 | 构建、`e2e:space-review`、`e2e:vision`、MOCK 冒烟、Java 24 项通过；全工作流因商品详情旧选择器失败；见任务记录 | UI/几何策略模拟验证通过；真实识别与数据库闭环未验收 |
| RECOG-003 自动尺寸 | 2026-10-14～15 工作区 | Java 48 项、构建、尺寸/空间/上传专项 UI mock 通过；真实 PNG 获两条一致参考，最大偏差约 0.10%；一次性 DB 副本确认持久化/幂等/过期拒绝通过并清理 | 已实现并完成专项验证；用户真实图纸未确认，跨样本质量待验收 |

| FLOW-002 复核提示 | 2026-10-15 工作区 | 构建、Java 50 项、空间/尺寸专项及 MOCK 冒烟通过；真实 DB 副本未逐个确认/重叠可保存并恢复 design，未知比例/自交拒绝，测试记录已清理 | 本轮范围验证通过；复核不拦截，无人工确认伪造；原始识别质量未扩大验收 |

| GEOM-004 空间模板 | 2026-10-15 工作区 | Java 57 项、构建、模板/空间/尺寸专项、MOCK 冒烟通过；真实 PostgreSQL 临时模板的异形/派生面积/来源版本/幂等/项目作用域检查通过并清理 | 本轮模板保存与复用范围验证通过；未声称完整建筑识别/约束排版或全工作流通过 |

| GEOM-005 单空间视图 | 2026-10-15 工作区 | 前端构建、单空间/空间核对/模板专项和 MOCK 冒烟通过；人工查看负坐标 L 形单空间截图 | 本轮视图隔离范围验证通过；整层数据保留；未扩大真实识别/建筑约束排版验收 |

| LAYOUT-002 单位模块图例 | 2026-10-15 工作区 | 构建、家具模块/单空间/模板专项及 MOCK 冒烟通过，人工查看同源线稿截图 | 本轮共享目录/毫米规格/图例渲染与恢复验证通过；复杂排版约束与正式推荐另行推进 |

| LAYOUT-003 一键多排 | 2026-10-15 工作区 | 构建、算法独立检查、自动多排/图例/单空间 UI mock、MOCK 冒烟及截图检查通过；同尺寸模拟房间为 6 件/3 排 | 本轮多排与间距/轮廓保护通过；未替换真实用户布局，不代表建筑层通达性或完整方案验收 |

| LAYOUT-004 自动应用入口 | 2026-10-15 工作区 | 构建、旧 row/3件恢复专项、图例 UI mock、MOCK 冒烟及截图检查通过；同数量移动和视口操作可见性检查 | 主按钮不再受旧单排限制，当前/预估/实际反馈区分；未替换用户真实布局 |

| LAYOUT-005 自定义与逐件添加 | 2026-10-15 工作区 | 构建、自定义/手动放置专项、自动排版/图例/单空间回归、算法检查及 MOCK 冒烟通过；已查看模拟截图 | 本机目录/实例快照及逐件点击范围通过；云端 JSON 恢复仅 mock 证据，未改用户真实布局 |

| LAYOUT-006 模块删除 | 2026-10-15 工作区 | 构建、删除专项、自定义 UI mock、MOCK 冒烟、选中删除截图与文档检查通过 | 画布/目录删除及各自撤销通过，其他空间/实例快照保留；真实服务未新增验收 |

| 远程主分支合并 | 2026-10-15，`2413a93` → `5cd00f8`，快进合入 4 个商品相关提交 | 本地未提交工作已备份并恢复，处理 4 处冲突；250 个原本地改动路径逐项核对，差异仅在远程重叠文件；前端构建、Java 75 项、删除/自定义专项 UI mock 与差异/文档链接检查通过；完整工作流仍在商品详情旧 button 选择器超时 | 合并完成；保留合并前 stash 备份与未提交状态，未推送、未运行数据库迁移或重启业务服务；不扩大真实业务验收 |

| 本地分批提交 | 2026-10-15，基于 `5cd00f8` 按依赖拆分空间后端、识别校准、模板后端、手动布局、画布集成、文档和截图 | 前三批后端快照分别通过 Java 34 项、68 项及模板专项 7 项；手动布局与画布集成各自构建通过；画布快照的自动排版算法、自定义/删除模块 UI mock 通过；契约 schema 自检及 15 个正例/5 个反例、38 份 Markdown 的 225 个相对链接检查通过 | 仅本地提交；未运行数据库迁移、未重启用户服务或执行真实商品/识别操作；完整工作流旧商品详情选择器问题仍保留 |

RECOG-004（2026-10-16）：Java 全量 102 项通过；同一真实 PNG 加缓存的真实 Qwen 初次输出执行墙线校正，三间总经办叠加专项核对通过（7 个目标候选采用 6 个，茶水间归属冲突保留）；配置、本地链接及差异检查通过。未重跑正式上传/数据库链路或跨图纸验收，见[任务记录](tasks/RECOG-004-local-wall-contours.md)。

业务验收记录尚未建立，本表没有将源码存在标为已验收。

GEOM-008（2026-10-16）：真实画布 API 保存/回读 revision 452；五处无自交和邻室重叠，无关空间、来源几何与比例证据保留；Java 102 项通过。未完成用户浏览器刷新核对，不扩大为新识别质量验收。

GEOM-008 休闲区追修：当前来源已换为 `FPA-38D532FB`；仅按新红框修正休闲区并保存画布 revision 453，真实 API 回读确认无关空间/对象与来源单位保留，实际前端几何模块校验无自交、无邻室重叠。人工修正与自动识别质量分别记录。

RECOG-005 / GEOM-008（2026-10-16）：新的真实百炼请求验证棋牌室独立定位 + 沿墙轮廓；开放分区仍未通过纯自动质量验收。Java 108 项、前端构建、轮廓继承纯函数与空间 UI mock 通过；实际 MyBatis/生产服务只读查询同图历史校正。当前人工修正最终保留用户新校准比例保存 revision 458，全体 15 空间有效且无两两重叠；未重启用户后端，详见任务记录。

远程主分支合并（2026-10-17）：本地 `b5e35a1` 与 `origin/main` 的 `953dc49` 合并为 `23eebaa`，保留空间删除、轮廓识别、移除项目资料和单图上传修复，并引入常用排布/间距及家具多选。处理 store 与进度文档冲突；两项 UI 测试改为允许空工作区初始化，不恢复自动示例填充。前端构建、排版算法、自动排版/多选/删除/空间核对 UI mock 通过；Java 共 115 项，112 通过、3 项数据库集成用例未配置而跳过。恢复未提交空间切换改动后再次构建，单空间/多选/自动排版 UI mock 通过；相关链接及差异检查通过。空间切换任务编号调整为 LAYOUT-009，避免与远程 LAYOUT-007 重复。保留备份分支与 stash；未推送、未重启业务服务、未执行真实数据库迁移或识别验收。

FLOW-003 排版平面预览（2026-10-20）：缩略图与大图共用实际空间/家具坐标和排版页家具线稿，修正简化色块及不同窗口下错位，放大查看区域。前端构建与专项 UI mock（异形、负坐标、旋转/镜像、三种窗口宽度）通过；真实业务验收待用户核对，见[任务记录](tasks/FLOW-003-proposal-confirmation-workbench.md)。

LAYOUT-009 核对页进入排版修复（2026-10-20）：入口按当前选中空间 ID 进入，不再固定优先第一个办公空间。构建、独立入口 UI mock 与空间核对回归通过；单空间旧全量脚本存在断言/按钮不匹配且未通过，详见[任务记录](tasks/LAYOUT-009-design-space-switcher.md)。未扩大真实业务验收。

LAYOUT-014（2026-10-20）：用途/模块匹配、会议桌椅与真实座位缺口、分组保留手动家具、自动推荐、入口禁放矩形、拉椅区与不落盘预览已实现。构建、三组算法、排版/空间入口/方案平面 UI mock 通过；Java 全量 157 项（154 通过、3 跳过），169 个相关本地文档链接及差异检查通过。正式业务服务未重启，真实布局保存与现场连续通路仍待验收，见[任务记录](tasks/LAYOUT-014-layout-planning-review.md)。

LAYOUT-015（2026-10-20）：按用户四张参考图固定一字/L 型职员台、一字/L 型屏风的 10 种完整组合；T 型 12 件、C 型 8 件、十字型 16 件，修正方向/镜像/座席，组内紧贴、净距默认 1000/1600/600/900mm。职员预设不再走通用推荐或按目标人数截断；新规则 `2026-10-reference-v4`，旧布局需显式重新应用。构建、全部参考坐标/图例契约/排版算法/规划函数，以及参考图例、桌椅流程、方案平面 UI mock 通过；175 个本地链接和差异检查通过，详见[任务记录](tasks/LAYOUT-015-exact-reference-presets.md)。真实用户空间与建筑约束不扩大验收。

LAYOUT-016（2026-10-20）：用户明确图例只规定样式，实际数量按场地排布。已使用 `2026-10-adaptive-reference-v5` 按最小单元重复、横纵比较与整单元避障，修正固定 6 件等上限；同截图尺寸的矩形模拟为 36 件（实际仍按用户轮廓/障碍计算）。构建、自适应/规划/样式算法、全部 10 样式与专项 UI mock、方案平面回归及 179 本地链接/差异检查通过，详见[任务记录](tasks/LAYOUT-016-space-adaptive-reference-layout.md)。

LAYOUT-017（2026-10-20）：取消空间用途对家具排版的硬限制，会议室只作建议；去除重复产品样式入口，新增独立屏风模块，按模块派生兼容排布，选择不自动切页。其他家具支持单件居中/按场地与目标件数，前后端确认按实际主模块计算。构建、四组算法与四组 UI mock 专项通过；真实服务保存待验证。详见[任务记录](tasks/LAYOUT-017-module-selection-and-space-advice.md)，替代 LAYOUT-014 的会议室模块限制。

LAYOUT-017 验证补记：Java 158 项（155 通过、3 项数据库环境未配置跳过），187 个文档链接及差异检查通过；最终构建/规划算法/家具选择 UI 回归通过。

LAYOUT-018（2026-10-20）：增加实际四边离墙和横纵组间净距，预览/应用/拖动共享毫米测量；补齐 L/圆角 L/屏风及主管高管桌的座席示意；支持每次 90° 旋转视图、复位、旋转后拖动及尺寸显隐。构建、测量/相机与规划算法、参考尺寸/10样式/家具选择/自适应/桌椅规划/方案平面专项 UI mock 通过；已人工核查截图，修正密集标签重叠和旋转文字裁切。后端未改、未操作真实业务布局，详见[任务记录](tasks/LAYOUT-018-reference-dimensions-and-view-rotation.md)。

LAYOUT-019（2026-10-20）：职员圆角 L 桌并入 L 型屏风卡位。`desk-l-rounded` 转为目录隐藏（旧实例保留），L 型单排/对坐开放给 L 型屏风卡位，共六种排布、默认 L 型单排；职员 L 桌与既有布局规则版本不变。构建、六组算法测试与家具目录/自动排版/模块选择/规划/参考/自适应/会议/自定义/删除/多选 UI mock 及 MOCK 冒烟通过；一并修复四个脚本的既有过时断言；e2e:single-space 仍为既有已知失败，详见[任务记录](tasks/LAYOUT-019-merge-rounded-l-desk-into-l-screen.md)。

RENDER-003（2026-10-20）：修复选品后生图仅提交占地图的问题。新增后端商品可用性/图片核验、去重商品参考板、P编号到家具清单映射、多图供应商请求；记录和界面明确实际商品参考与旧任务。构建/效果预览 UI mock 通过，Java 验证见[任务记录](tasks/RENDER-003-selected-product-image-references.md)。未重启后端或调用真实收费生图，视觉对应待验收。

RENDER-004（2026-10-20）：生图从图库补充主图及当前变体/公共辅助图，每款最多 4 个不同角度，去重并记录实际张数；主图失效时尝试其他可用图。生成输入改为无文字立体空间引导，平面图仅留页面核对，正/负提示限制完整场景、禁止中央图板/清单/拼贴。构建、效果预览 UI mock、Java 全量 169 项（166 通过/3 跳过）及最终相关 21 项通过；本地引导图人工查看、191 个链接和差异检查通过。实际模型视觉效果需重启后端重新生成验证，见[任务记录](tasks/RENDER-004-multiview-products-and-scene-guide.md)。

RENDER-005（2026-10-20）：将真实多边形、主模块行列、朝向/镜像、实际离墙和组间净距、禁放区及原户型来源关联加入生成约束，移除逐件原始坐标长清单，立体引导补充 L 型占地；页面可查看本次测量。用户当前几何复算为 8×3、纵向净距 600 mm，左右 926/上 498/下 1626 mm。构建、效果预览 UI mock、Java 全量 172 项（169 通过/3 跳过）及相关 24 项通过；本地引导人工核对通过。未重启后端、未重新收费生图，实际视觉待验收，见[任务记录](tasks/RENDER-005-physical-layout-context.md)。

GEOM-011（2026-10-21）：按用户柱与门洞示例完成人工建筑约束首版。空间核对可聚焦单个空间并拖拽标柱、门洞净空和禁放区，支持尺寸编辑、撤销、刷新和模板保留；柱扣净面积，门洞净空不扣面积，自动/手动排版及后端确认共同避障。构建、三组排版算法、专项/空间/模板/规划 UI mock、全工作流、MOCK 冒烟和 Java 185 项（182 通过、3 跳过）通过；两张专项截图已人工查看。仅覆盖矩形人工标注，未执行自动识别、真实数据库或用户原图业务验收，见[任务记录](tasks/GEOM-011-space-obstacles.md)。

GEOM-011 门洞圆弧修正（2026-10-21）：按用户复核将门洞净空从外接矩形改为以铰链为圆心的四分之一圆扇形，支持半径和四个开启方向；前后端排版碰撞均使用扇形实际轮廓，不再禁放整个外接矩形。旧矩形门洞在草稿加载时升级，保留 ID 并仅使对应空间排版失效。构建、排版算法、专项/空间/模板/规划 UI mock 和 Java 全量 186 项（183 通过、3 跳过）通过，最新专项截图已人工查看；仍不包含自动门洞识别。

GEOM-011 约束移动编辑修复（2026-10-21）：已放置柱、门洞净空和禁放区支持选中后拖动移动；矩形使用四角手柄，门洞使用弧线半径手柄，保留数值编辑、换向、删除和撤销。操作草稿与房间轮廓分离，保存原位更新稳定 ID，失败/取消不改变旧几何；专项 UI 验证柱/门洞移动和手柄编辑、刷新恢复及房间轮廓不变。

GEOM-011 贴墙柱吸附（2026-10-21）：柱/井创建、移动、手柄和数值编辑增加可开关的贴墙吸附，按缩放计算阈值且最大 20mm，对齐所属空间水平/垂直边；门洞和普通禁放区不参与。算法覆盖阈值内外与上下/左右边，UI 覆盖墙内 10mm 创建吸附、已放置柱移动吸附及关闭开关保留偏移；斜墙吸附未纳入本版。

## 2026-11-25 CAT-012 商品库智能搜索与筛选器（已完成；真实只读核对阻塞）

- 后端 `/api/v1/products/page` 支持八类筛选参数与 facets 计数；前端商品库改为后端分页 + 双栏筛选弹层（草稿态），见 [CAT-012](tasks/CAT-012-smart-search-filter.md)。
- 验证：`mvn -f backend/pom.xml test` 退出码 0；`pnpm build` 退出码 0；`pnpm e2e:product-filters`、`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke` 通过；`pnpm e2e:favorites-page` 首跑 line 326 偶发失败、重跑通过；`node scripts/test-product-filter.mjs` 通过。
- 未执行：本地 `mvn spring-boot:run` 启动失败（Maven MojoExecutionException，本地数据源/环境不可用），计划中对测试主库与 Office 在线接口的只读核对阻塞，待环境恢复后补做。

## 2026-11-25 CAT-012 追加：筛选抽屉与尺寸区间（已完成）

- 「全部筛选」改为右侧抽屉（横向分组页签+纵向堆叠+展开全部）；选项商品计数全部移除；尺寸改为按主库真实分布的 7 个区间（`widthRanges`），详见 [CAT-012](tasks/CAT-012-smart-search-filter.md)。
- 验证：后端全量测试退出码 0、前端构建退出码 0，筛选/workflows/收藏/冒烟 E2E 全部通过。真实环境需重启本地后端加载新类后核对。

## 2026-11-25 CAT-012 交互调整

- 筛选抽屉改为点选立即出结果、保持打开多选，底部「清空 / 完成」；失败保留旧列表并回滚点选。筛选/workflows/收藏/冒烟 E2E 全部通过。

## 2026-11-25 CAT-012 非模态与中性样式

- 筛选抽屉非模态、可直接点商品进详情；选中态去紫色高亮改中性色。筛选/workflows/收藏/冒烟 E2E 全部通过。

## 2026-11-25 CAT-012 隐藏未知分类选项

- 筛选项移除「未归类 / 未标注」，商品本身仍全部可见；后端全量测试与前端四套 E2E 通过（favorites 偶发后重跑通过）。

## 2026-11-25 CAT-012 搜索 NPE 修复

- 修复编码为 null 商品搜索时 `List.of` 抛 NPE 导致系统异常的问题，补单测；后端全量测试退出码 0。需重启本地后端生效。

## 2026-11-25 CAT-012 嵌入式侧栏

- 打开全部筛选时商品区整体左移 400px，抽屉从工具栏下方开始、不再遮挡商品图；四套 E2E 通过。

## 2026-11-25 CAT-012 页签追踪与箭头

- 筛选抽屉滚动时顶部页签自动追踪分组，箭头改细线 SVG 图标；四套 E2E 通过（favorites 偶发后重跑通过）。

## 2026-11-25 CAT-012 面板互换与开合

- 筛选面板与收藏侧栏位置互换、顶部对齐工具栏，「全部筛选」再点收起；四套 E2E 通过。

## 2026-11-30 QUOTE-001 报价预览核对状态修复

- 修复 Vue 响应式草稿对象身份比较导致匹配接口响应被丢弃、弹窗长期显示“正在核对”的问题；弹窗核对已确认快照时正确显示 revision/创建时间并禁用重复确认。
- 前端构建、`pnpm e2e:quotes`、Java 报价专项 40 项和 `git diff --check` 通过；E2E 使用模拟 API，真实 Office 数据库及业务链路未验收。详见 [QUOTE-001](tasks/QUOTE-001-project-quotation.md#2026-11-30-确认草稿匹配与弹窗版本)。

RENDER-010（2026-11-23）：在 `experiment/render-product-agent` 同步静态 v6 后，实现生图前商品视觉理解最小闭环：Qwen-VL 结构化商品档案、内容寻址缓存、严格校验、保守1–2张选图、程序提示词编译、静态降级和页面追溯；同时把白模门窗贴墙规则接入后端结构图、布局事实和建筑审核。后端全量319项运行/0失败/3跳过，前端构建和效果图UI mock通过，已人工查看简单门窗结构图；未调用真实模型或收费生图，真实效果、多实例缓存和静态/智能体 A/B 尚未验收，共享门窗修复需先同步静态对照。详见[任务记录](tasks/RENDER-010-product-visual-agent.md)。

RENDER-011（2026-11-24，实验中）：实现 v9 三图生图输入，F编号平面图从仅人工核对改为实际参与生图；新增世界毫米地面轮廓、平面/白模归一化坐标、P商品数量、确定性两排直线/顺序/间距/头尾描述，以及一对一中心偏移和地面IoU审核。页面可追溯三图、坐标和几何结果，旧任务保持原语义。后端全量340项0失败/0错误/3跳过，前端构建和全mock效果图UI回归通过。普通生图模型仍不保证严格坐标遵从，阈值待真实样本校准；真实收费生图尚未验收。详见[任务记录](tasks/RENDER-011-spatial-layout-control.md)。

## 2026-11-25 CAT-012 合并 upstream/main

- 八组高级筛选整合进上游 browse 混排链路，冲突全部解决；后端全量与前端四套 E2E 通过。高级筛选生效时仅匹配公共库商品。

## 2026-11-25 CAT-012 二次合并

- 合并上游本地商品收藏功能，冲突解决；favorites E2E 时序断言加固；全量测试与四套 E2E 通过。

## 2026-11-27 LAYOUT-049 参考原图一键清空并识别

- 识别原图家具被「请清除当前画布上的家具」拦截时，面板内新增「清空画布家具并继续识别」按钮，显式确认后清空并自动发起识别，不再返回组合布局手动清空；前端构建与预览拖动 E2E 通过。详见[任务记录](tasks/LAYOUT-049-clear-and-recognize.md)。

## 2026-11-28 LAYOUT-045 家具任意角度旋转改为自动应用

- 单空间设计选中家具的角度输入去掉「应用」按钮：Enter 应用并取消选中（操作条收起，直接看到成品状态），焦点离开输入框（点击画布/其他家具/任意操作）自动落库，仅 Esc 放弃；统一 blur 即提交以消除与选中集 watch 的事件竞态。另修复 e2e mock 项目缺 `permissions: ['EDIT']` 被新版工作区权限门禁拒载的既有问题。构建与多选/预览拖动/3D 白模 E2E 通过。详见[任务记录](tasks/LAYOUT-045-furniture-arbitrary-rotation.md)。

## 2026-11-28 LAYOUT-050 识别进行中的排版写入门禁

- 识别原图家具进行中，同空间的添加家具/应用排版/清空排版先弹画布中央门禁：「取消识别并继续」放弃任务后放行，「保持识别」中止操作；不再静默浪费识别结果。前端构建、预览拖动与工作流 E2E 通过。详见[任务记录](tasks/LAYOUT-050-recognition-write-gate.md)。

## 2026-11-30 PR #34 参考图识别与家具旋转

[合并修复记录](tasks/LAYOUT-050-recognition-write-gate.md#2026-11-30-pr-34-合并修复) 识别任务和写入确认绑定方案及画布上下文，取消可以丢弃等待确认期间刚返回的原任务结果。前后端按实际旋转占地核验斜向家具。Java 全量 521 项，0 失败、14 跳过。前端构建、八项算法和六项模拟 UI 通过，真实业务验收待执行。

## 2026-12-05 TENANT-006 系统管理员跨工作区项目巡查

- 管理员按 `is_system_admin` 只读查看全部工作区项目：列表全局可见并返回所属工作区，前端新增工作区筛选与列表列，总览页首、顶栏、画布、清单与报价页显示工作区与「只读查看」。读接口（画布、图纸、方案、效果图、模板、参考图、成员、收藏）统一放行；编辑、成员管理、毛利与导出权限不继承。
- 报价采用「金额巡查」口径：已确认报价金额与明细可读，成本基础仍由 `MARGIN_READ` 控制，导出仍要求 `EXPORT_QUOTE`。
- 项目预算按项目所属工作区解析本地商品参考价；图纸与效果图文件改由带楼层读取校验的控制器提供。
- 后端全量 676 项通过（0 失败、56 跳过），前端 `npm run build`（本机无 pnpm）、`e2e:workflows` 与新增 `e2e:admin-audit` 通过。新增 `OfficeProjectAuditPostgresTest` 真实双工作区巡查用例（需 `RSDP_TEST_POSTGRES_URL`，本地未配置时跳过）。真实管理员账号端到端与跨工作区本地商品详情图片仍未验收。详见 [TENANT-006](tasks/TENANT-006-admin-project-audit.md)。
- 2026-12-09 PR #74 评审修复：合入最新 `origin/main` 解决 `LocalOfficeProductCatalog`、`frontend/package.json`、`docs/status.md` 冲突；空间核对页（`SpaceReview`）应用 `auditView` 只读拦截，隐藏删除/编辑/复核/撤销恢复入口并拦截 `Delete`/`Backspace`、`Ctrl+Z`/`Ctrl+Y` 等修改操作；报价页切换项目通过 `workspace.selectProjectContext` 同步顶栏所属工作区徽章；`OfficeProjectAuditPostgresTest` 补齐必填 `dealer_slot_no`。验证：`mvn -f backend/pom.xml test`（729 项运行、0 失败、76 跳过，含未配置 `RSDP_TEST_POSTGRES_URL` 时跳过的 Postgres 用例）、`frontend` `npm run build`（本机无 `pnpm`）、`e2e-admin-audit.mjs`、`e2e-space-review.mjs`、`e2e-quotes.mjs`、`e2e-workflows.mjs` 均通过（均使用模拟 API）。

## 2026-12-04 CAT-023 本地商品上下架（编码待验证）

- 新增 `office_product.shelf_status` 与 `office_product_shelf_batch` 迁移；统一接口 `PUT /api/v1/office/local-products/shelf`，单件=数量 1 的批次，整批原子、逐商品 revision、排序加锁、batchId 幂等；列表接口增加 `status` 筛选与 `onCount`/`offCount`。
- 选品/报价的商品解析统一过滤 `shelf_status='on'`，下架后退出新选品与新报价，已选方案与已确认报价保留。
- 前端本地商品页新增上架/已下架页签、当前页勾选、单件与批量上下架按钮及确认弹窗。
- 验证：Java 主/测试编译与 `clean test` 通过，新增 `LocalProductShelfPostgresTest`（Postgres 门控）；前端 `pnpm build` 因沙箱 pnpm 卡死未执行。详见[任务记录](tasks/CAT-023-local-product-shelf.md)。

## 2026-12-16 空间整体移动带动空间内全部内容

- 空间核对页整体拖动空间时，`updateZonePolygon` 识别纯平移并在同一条历史记录/修订内同步移动：家具（含商品引用/旋转/镜像等字段）、柱/井道/禁放区/门洞净空/窗等障碍、泡泡布置区（含椭圆控制框并保留墙距量测）、设施、通道（纵向/横向位置与有限起止端点）、带 `zoneId` 的批注/箭头/参考图及测距自由点；原始识别 `sourcePolygon` 保持不变。缩放、顶点/边编辑与重描不带动内容。
- 坐标换算集中在新纯函数模块 `app/utils/spatial/zoneTranslation.ts`：画布坐标（轮廓/家具/通道/批注）直接平移，WORLD_MM Y 向上几何（障碍/布置区/设施）按 `reviewUnit` 取反 Y 增量。沿用 `updateObject` 的确认失效、自动复核、持久化与撤销流程，一次撤销同时恢复空间与内容。
- 空间列表（`ReviewRoomList.vue`）在整体拖动有内容空间期间（`SpaceReview.vue` 传入 `suppress-warnings`，内容判定由 `zoneHasContent` 判断）不显示几何/重叠临时警告与“需修正”标记；松手提交后自动平移内容并恢复检查，避免拖动预览轮廓尚未带动内容时的误报。
- 验证：`pnpm test:zone-translation`（含新增浮点容差边界）、`pnpm build`、`pnpm e2e:zone-move`（独立预览服务 + 模拟 API，覆盖毫米空间拖动、拖动期间空间列表抑制临时警告、松手后恢复检查与撤销）通过；本轮相关 `e2e:workflows` 与 `MOCK_API=1 e2e:smoke` 也已适配当前界面并通过。`e2e:space-review` 最终仍停在后续 `boolean-bar` 旧步骤文案，未记为通过；未做真实后端/数据库业务验收。

## 2026-12-18 LAYOUT-058 四人桌独立家具模块与图例

- 职员桌目录新增「四人桌（隐藏柜）」2400×1200、「四人桌（不隐藏柜）」2800×1200 与「对桌」1200×1200 三个独立模块（分别计 4/4/2 工位），图例用虚线/实线区分隐藏与外露 400 柜体，四人桌与对桌柜体均用竖边 + 两条折线（隐藏虚线、不隐藏实线），对坐中线避开柜体，画布与白模按实际人数显示座位；对桌图标为左侧对坐虚线与右侧柜体折线条（柜体现改虚线）、不区分柜子是否隐藏，柜体条比例沿用职员直线桌的 24%；四人对桌/对桌续桌被拉开后再贴回相邻桌面会自动重新编组并恢复主续标记。后端匹配识别人位并排除会议桌。四人桌与对桌均只提供左右加号，点击后按实际贴边生成对桌续桌并编入手动组（可连续扩展，组内主续可切换）。手动目录删除「弧形职员L桌」只保留「职员L桌」，旧弧形/圆角 L 模板保留兼容且前端槽位与后端匹配归为同一选品类；职员直线桌上下加号、目录上下贴边放置与拖动贴回重连统一合并为一张对桌模块（进深加倍，行内保留组与主续，独立放置不带组角标；已选品桌保持旧两件单元）；Y 桌三个臂及直线链末端续桌也改为每张单件 1200×1200 对桌模块（沿径向贴边，旧版两张直线桌 Y 链路只读兼容并可从原中心线末端继续扩展）。新增「职员L型对桌」1400×2800 独立模块（两张 L 桌上下镜像拼合、中间虚线接缝、2 工位），扩展沿用职员L桌的上下左右四向与镜像/同向组合，按实际凹形轮廓做占地、碰撞与后端校验；单张 L 桌向上镜像添加、左右镜像拼成横向对桌（2800×1400）、目录贴边或拖动贴回拼成完整轮廓时直接合并为一张职员L型对桌模块，同向并排仍为主续桌（旧版两张 L 桌对桌单元只读兼容），并修复镜像批量左右扩展沿反向局部轴叠回源桌的问题。目录中「对桌」更名「职员直线对桌」，四人桌不再区分隐藏/不隐藏柜只保留一个「职员四人桌」2400×1200（旧不隐藏柜模板保留兼容并隐藏），目录顺序调整为直线对桌排在直线桌下一行、L型对桌排在L桌下一行。选品意图识别与省钱的选品逻辑尚未开始。详见[任务记录](tasks/LAYOUT-058-four-person-desk-module.md)。
2026-12-26 [RENDER-025 生图协议解耦](tasks/RENDER-025-image-protocols.md) 默认 Nano Banana 使用 OpenAI 兼容中转，原异步接入后来停用。历史验证通过 Java 定向 74 项和全量 1,135 项（144 项跳过，0 失败），前端构建和模拟 UI 回归通过。

2026-12-26 [RENDER-024 生图模型实例](tasks/RENDER-024-image-model-instances.md) 已完成重构及本地验证。`rsdp.render` 按协议分组，每项独立配置 ID、请求名、显示名、地址、密钥和能力。自定义 `providers` 配置需[迁移](render-configuration.md#后端配置)。JDK 21 专项 68 项通过，全量 1129 项（0 失败、0 错误、144 跳过）；前端构建及效果图模拟 UI 回归通过。未做真实收费生图或账号验收。

2026-12-25 [RENDER-023 生图模型统一接入层](tasks/RENDER-023-image-model-adapter.md) 已完成重构和本地验证。`providers.<format>.models` 按格式复用 `RenderImageClient`，模型 ID 同时作为显示名和请求模型名。必须显式选模，不再按域名或旧协议变量切换；原生接口部署需[迁移模型列表与地址](render-configuration.md#后端配置)。保留历史快照读取，补全 OpenAI URL 下载。JDK 21 专项 68 项通过，`mvn -f backend/pom.xml clean test` 1129 项（0 失败、0 错误、144 跳过）。前端构建、`pnpm e2e:render-preview`（模拟 API）与两份 Compose 配置校验通过。未执行真实收费生图、真实账号验收或部署。
