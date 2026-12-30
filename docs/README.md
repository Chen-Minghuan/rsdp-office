# RSDP 办公智能体前端应用

基于 Nuxt 4 + Vue 3 + Pinia + Tailwind CSS v4 的可迭代前端应用。图标统一使用 `@heroicons/vue`（通过 `app/components/AppIcon.vue` 按名调用）。

| 文档 | 回答的问题 |
| --- | --- |
| [项目规则](../AGENTS.md) | 修改项目时要遵守哪些约定 |
| [产品需求与验收](product-requirements.md) | 用户要完成什么，每一步怎样算完成 |
| [架构与空间数据契约](architecture.md) | 识别、画布、排版、商品和效果图如何对应 |
| [数据录入员、双价与项目计价](tasks/TENANT-009-data-entry-pricing.md) | 谁维护售价和出厂价，各角色能看到什么 |
| [经销区乘除计价](tasks/TENANT-012-pricing-modes.md) | 经销商选择乘法或除法，负责人可调的范围及切换方式对已有项目的影响 |
| [公共商品报价有效性](tasks/TENANT-010-rsku-price-validity.md) | 如何筛选有效出厂价，失效时如何处理项目预算、报价及历史快照 |
| [经销区只读监管](tasks/TENANT-008-dealer-oversight.md) | 管理员可查看的业务详情、项目动态以及报价和毛利隔离规则 |
| [经销商小组与跨组项目协作](tasks/TENANT-007-dealer-teams.md) | 小组组长和项目负责人如何分开指定，调组后哪些数据保持不变 |
| [项目成员与厂家业务员权限](tasks/TENANT-006-project-members-and-sales.md) | 谁能添加、移除和授权，管理员如何分配业务员，旧数据怎样迁移 |
| [项目动态与时间线](tasks/PROJECT-006-project-activity.md) | 记录哪些事件、历史保留多久、不同角色能查看哪些动态 |
| [Office 数据库账号与权限关系](office-database-roles.md) | 系统账号、工作区、项目成员、本地商品录入和 RSDP 审核如何关联 |
| [按经销区管理账号](tasks/TENANT-011-admin-by-dealer-area.md) | 管理员和主号分别管理哪些账号，以及商品录入授权边界 |
| [Java 内置商品同步](tasks/DEV-001-test-product-sync.md) | 鉴权拉取工作区商品、规格、图片和参考价，保留本机项目及排版 |
| [闲置图纸识别表清理](tasks/DB-001-retire-unused-floor-plan-storage.md) | 存量核对、24 张默认表的迁移和业务回归 |
| [旧助手消息清理](tasks/DB-002-retire-unused-agent-messages.md) | 默认库 23 张表、旧助手接口和存量迁移 |
| [本机 Office 库清理](tasks/DB-003-local-office-cleanup.md) | 本机 24 张业务表、旧排版归档及备份恢复验证 |
| [Office 读取性能](tasks/PERF-001-office-read-performance.md) | 项目预算异步加载、商品详情去重、选品目录回源合并和实测口径 |
| [Office 批量查价和商品库分页](tasks/PERF-002-batch-prices-catalog-pagination.md) | 预算冷读、商品库分页、报价和权限验证 |
| [效果图家具核价](tasks/PERF-005-render-prices.md) | 已选商品独立查价、前台恢复静默核验、公共商品并发核价 |
| [款式推荐加载与本地运行恢复](tasks/PERF-003-recommendation-loading.md) | 运行 JAR 隔离、画布重复保存合并及超时重试 |
| [楼层加载与商品目录并行](tasks/PERF-004-canvas-catalog-loading.md) | 画布先显示、目录失败重试、楼层隔离和首屏实测 |
| [Office 角色、主号名额与授权设计](tasks/TENANT-004-office-role-model.md) | 表关系、20 个主号上限、主号逐人授权和存量迁移 |
| [开发规范与流程](development.md) | 开始任务、实现、验证和交付如何执行，分支、提交、PR 与合并约定见 [Git 协作规范](development.md#9-git-协作规范) |
| [进度表](status.md) | 当前实现到哪里，差距是什么，下一项做什么 |
| [登录后办公空间展厅](tasks/HOME-001-office-homepage.md) | 全屏封面、滚动案例、工作台入口和系统管理员内容管理 |
| [图片/PDF 识别模型配置](vision-configuration.md) | 模型切换、后端密钥、PDF 页码及识别边界 |
| [提示词 A/B/C/D 实验](tasks/RENDER-012-prompt-ab-experiment.md) | 完整/精简提示词、平面图贡献与 Prompt Extend 的对照实验 |
| [MiniMax H3 空间效果图](tasks/RENDER-015-minimax-h3-image.md) | 多图生图、后台任务、历史记录兼容和本机验证 |
| [TTAPI gemini-nano-banana-3 效果图](tasks/RENDER-019-ttapi-nano-banana-3.md) | 生图模型选择、参考图、异步任务与联调记录 |
| [统一效果图提示词编译与提交](tasks/RENDER-030-unified-prompt-compiler.md) | 六种模式、图号与实际图片同源、正负向文本保存及协议透传 |
| [Gemini 装修选品朝向核对](tasks/RENDER-031-decor-orientation.md) | 图4平面核对图、逐件使用朝向与历史三图兼容 |
| [Gemini 装修选品软装引导](tasks/RENDER-032-gemini-soft-decor.md) | 绿植、墙饰、线性灯按勾选追加提示词，保留布局和商品约束 |
| [Gemini 装修选品固定风格](tasks/RENDER-033-gemini-decor-style.md) | 浅灰商务、暖木自然的材质、色彩、光照及商品还原边界 |
| [六模式结构化生图提示词](tasks/RENDER-034-structured-render-prompts.md) | 机位和前墙、饰面与软装策略、座椅逐件回退及真实配对初筛门槛 |
| [Gemini 装修选品效果图商品框](tasks/RENDER-035-product-hotspots.md) | 同机位家具投影、成图定位审核、交互画布与商品快照 |
| [商品定位与外观审核解耦](tasks/RENDER-036-product-location.md) | 独立定位、密集场景补查、分级展示与历史成图重新定位 |
| [家具定位 Vision 模型接入](tasks/RENDER-040-vision-models.md) | 独立实例、协议适配、模型切换与旧生图网关兼容 |
| [生图及商品定位接入层修复](tasks/RENDER-041-model-access-hardening.md) | 并发审核、收费前复核、结果解析、历史定位、诊断及提示词资源外置 |
| [Gemini 4 Hydrogen 商品定位（历史）](tasks/RENDER-037-gemini-product-location.md) | 复用 Nano Banana 3 的 OpenAI 连接，独立识别商品位置 |
| [效果图商品圆点与价格卡片](tasks/RENDER-038-product-markers.md) | 家具信息开关、悬停预览与点击锁定定位框、右键查看商品详情及标记避让 |
| [软装预览即时反馈与后台生成](tasks/RENDER-039-background-decor.md) | 站内离页、后台备图与编译、自动查询和保存、收费前复核 |
| [生图执行、交付与生成策略解耦](tasks/RENDER-028-generation-policy.md) | 协议声明、同步 URL 补下载、生成策略与历史快照兼容 |
| [OpenAI 结果补下载](tasks/RENDER-027-openai-download-recovery.md) | 结果地址持久化、查询时补下载、次数和计费边界 |
| [后台生图共享调度器](tasks/RENDER-026-shared-render-scheduler.md) | 单 JVM 并发、按模型限额、有界等待和超时处理 |
| [生图协议与供应商解耦](tasks/RENDER-025-image-protocols.md) | OpenAI 中转与 TTAPI 专用协议、旧配置迁移、图片下载策略 |
| [生图模型独立实例](tasks/RENDER-024-image-model-instances.md) | 按协议分组、同名模型多地址、能力隔离、历史任务与迁移 |
| [生图模型统一接入层（历史）](tasks/RENDER-023-image-model-adapter.md) | 初版模型注册、协议适配、能力配置、提示词资源和验证记录 |
| [单图软装预览](tasks/RENDER-021-decor-render.md) | 固定机位装修底图、软装选项与实景排版对照 |
| [按已选规格准备效果图](tasks/RENDER-020-selected-product-input-cache.md) | 商品快照、参考图缓存、权限校验与目录超时回归 |
| [Qwen 保留排版与逐件审核](tasks/RENDER-022-qwen-preserve-layout.md) | 固定机位、桌面分缝和成图结构审核 |
| [效果图完整房间结构参考](tasks/RENDER-016-complete-room-guide.md) | 完整墙面、门窗贴墙和参考图核对 |
| [实例级效果图场景](tasks/RENDER-017-instance-scene.md) | 实例选品、立体与平面参考、固定机位和回归核对 |
| [共用白模与生图参考](tasks/RENDER-018-shared-three-reference.md) | Three.js 几何复用、固定机位导出和任务校验 |
| [三图空间控制与几何审核](tasks/RENDER-011-spatial-layout-control.md) | F/P三图、地面坐标、两排直线描述与位置审核的实验边界 |
| [底图先行与后台并行识别](tasks/RECOG-007-progressive-recognition.md) | 预览先到、模型并行、真实进度和标准图缓存 |
| [原图墙线约束](tasks/RECOG-004-local-wall-contours.md) | 原图墙线与封闭区域校正、来源坐标映射和异常保留 |
| [房名定位与同图轮廓继承](tasks/RECOG-005-label-grounding-and-correction-reuse.md) | 棋牌室位置校正、开放分区人工边界继承及真实/模拟验证范围 |
| [玻璃立面办公图轮廓修正](tasks/RECOG-006-glazed-office-contours.md) | 5.png 当前稿九处修正、顶部玻璃/柱角/门洞校正与真实底图重放 |
| [细双线隔墙与同名房间纠偏](tasks/RECOG-008-thin-partitions-and-repeated-labels.md) | 7.png 错位原因、结构网络、重复房名匹配与两张冻结实图回归 |
| [旧稿覆盖与隔间碎片修复](tasks/RECOG-009-contour-history-and-partitions.md) | 会议室截短旧框保护、来源轮廓恢复、女卫/电梯厅补救与未完成范围 |
| [中央办公区漏失修复](tasks/RECOG-010-missing-open-office.md) | 越界模型轮廓被过滤、同名组连带失效与开放地面追踪补救 |
| [Qwen 接入任务](tasks/RECOG-002-qwen-vl-integration.md) | 本轮模型接入与验证记录 |
| [PNG 墙网拓扑识别](tasks/RECOG-011-png-wall-topology-pipeline.md) | Qwen 语义识别、墙网构建、门洞闭合与空间多边形化 |
| [移除未启用分割服务](tasks/RECOG-015-remove-unused-segformer.md) | 清理服务、Java 接入、Docker 和环境配置，保留栅格墙线核查 |
| [空间完整性回退修复](tasks/RECOG-014-space-completeness-recovery.md) | 8.png 漏识别、恢复初始候选与保守墙线核查 |
| [语义切换空间丢失修复](tasks/RECOG-013-recognition-pipeline-recovery.md) | 主请求文字定位补位、同名部分匹配、未命名墙网候选与真实输入回归 |
| [尺寸标注与比例确认](tasks/RECOG-003-dimension-calibration.md) | 自动读取标注、一致性校验、用户确认和真实图纸实测 |
| [单张图纸上传](tasks/UPLOAD-001-single-drawing.md) | 单图选择/拖放、更换与旧识别预览清理 |
| [当前图纸进入对应空间](tasks/UPLOAD-002-drawing-canvas-handoff.md) | 上传 ID/识别绑定、后台空间入口、旧底图/模板/家具隔离与空稿恢复 |
| [图纸工作台与垫图描摹](tasks/UPLOAD-003-drawing-workbench-redesign.md) | 上传与手绘入口、描摹坐标与保存、识别进度续查 |
| [仅上传未识别的画布入口与楼层匹配](tasks/UPLOAD-004-canvas-entry-guard.md) | 未识别时正常显示画布并保留编辑、楼层匹配、旧远端画布覆盖与识别中入口状态页 |
| [未识别上传图片的画布底图](tasks/UPLOAD-005-canvas-local-underlay.md) | 已识别沿用方案底图、未识别展示本地上传图片、无图片不显示底图 |
| [创建项目进入总览并下线旧图纸识别页](tasks/UPLOAD-006-project-create-overview-and-retire-drawing-page.md) | 旧图纸识别页退役、旧地址重定向、总览内上传与手动识别、楼层参考图空状态与新建侧栏调整 |
| [识别图纸覆盖已有空间确认](tasks/UPLOAD-007-overwrite-zones-on-recognition.md) | 已有空间时识别开始前弹窗确认，确认后识别并清空全部空间及家具/泡泡图/设施/购物车再应用结果，取消不开始识别；锁定空间拒绝清空；失败/刷新保留任务重试但同事期间修改画布须重新确认；取消恢复旧识别绑定；识别中画布页只显示识别状态 |
| [总览删除楼层平面图并清空空间](tasks/UPLOAD-008-overview-floor-drawing-delete.md) | 识别按钮下方入口（有图纸且有 EDIT 权限才显示）、二次确认后经画布与选品原子事务删除图纸并清空全部空间/内容/空间选品，锁定空间拒绝，保留参考图与撤销快照 |
| [空间核对页工具栏一键清除空间](tasks/SPACE-003-toolbar-clear-all-spaces.md) | 工具栏最右侧入口（仅空间核对页、EDIT 权限且有空间可用），二次确认后一次原子事务清空当前楼层全部空间/内容/关联购物车选品并保留楼层图纸底图，锁定空间拒绝，支持一次撤销 |
| [移除项目信息](tasks/WORKSPACE-001-remove-project-info.md) | 历史上传页精简、资料接口/表移除、设计数据保留与启动迁移 |
| [项目创建与多楼层](tasks/WORKSPACE-003-project-floors.md) | 项目/需求/楼层规划、分层上传与工作区隔离、楼层树和需求备注 |
| [项目空间规划树](tasks/WORKSPACE-008-project-space-plan.md) | 图纸上传前建立分区和房间、可选用途、保存和画布关联 |
| [五入口导航与项目总览](tasks/WORKSPACE-005-project-overview-navigation.md) | 工作台总览、固定封面、房间进度、图纸和兼容旧上传地址 |
| [项目总览空间选择与批删](tasks/PROJECT-008-overview-space-batch-actions.md) | 整行/复选框选择、取消、原子批删与固定空间编辑入口 |
| [项目总览固定参考图](tasks/PROJECT-006-fixed-project-reference-cover.md) | 项目级图片上传退役、前端固定封面、楼层参考图兼容与验证 |
| [项目总览图纸卡片与放大预览](tasks/PROJECT-007-project-overview-drawing-cards.md) | 图纸横向卡片、占位图、图片放大预览与焦点归还、楼层参考图卡片模式 |
| [项目阶段与工作台分类](tasks/WORKSPACE-006-project-status.md) | 阶段按方案确认派生、只读展示：设计中/交付中计数、筛选与进度列（人工修改已移除） |
| [项目需求 AI 总结](tasks/WORKSPACE-004-project-requirements-ai-summary.md) | 原文/总结双面翻转、事实抽取、版本复核、持久化缓存与真实模型验证 |
| [项目需求多附件与多来源总结](tasks/WORKSPACE-007-project-requirement-attachments.md) | 文字型 PDF/DOC/DOCX 上传、私有存储、手工补充与多来源 AI 总结、总结态隐藏附件 |
| [空间结构树编辑与文档 AI 解析](tasks/WORKSPACE-009-space-structure-tree.md) | 铅笔弹窗编辑楼层/功能分区/空间树、文档解析预览与合并保存、画布空间按名称绑定同步、左侧树颜色圆点 |
| [项目需求录入弹窗与搜索高亮定位](tasks/WORKSPACE-010-project-requirements-entry.md) | 上传按钮打开项目需求录入弹窗、文件暂存与保存、AI 解析预览、需求备注保存、搜索高亮与上下循环定位 |
| [工作区与经销商角色](tasks/TENANT-001-workspace-roles.md) | 经销商工作区隔离、主号开户、项目成员收紧与审计 |
| [工作区账号中心](tasks/TENANT-003-workspace-account-center.md) | 账号行悬停菜单、报价/账号直达与经销商角色隔离；收藏入口由 CAT-010 扩展为全角色 |
| [系统管理员跨工作区项目巡查](tasks/TENANT-006-admin-project-audit.md) | 管理员只读查看全部工作区项目与金额；工作区筛选、列表/详情标识与读写权限边界 |
| [项目报价](tasks/QUOTE-001-project-quotation.md) | 主号专属报价入口、系数与毛利率、多项费用、Excel 预览/下载与确认落库 |
| [商品主档统一](tasks/INTEG-001-product-master-integration.md) | 商品主档归 rsdp、工厂可见性（放行/黑名单）、office 只读投影（跨仓库方案） |
| [伟豪商品接入](tasks/INTEG-002-weihao-catalog.md) | 主库写入、录入来源、权限、Excel 批次与试点验收 |
| [Office 本地商品录入与 RSDP 逐商品审核](tasks/INTEG-003-office-product-review.md) | 本地商品表、自动推送、按录入批次生成审核单和逐商品入库 |
| [商品导入批量跳过已有型号](tasks/CAT-018-import-existing-models.md) | 重复型号集中展示、新商品继续导入、保存复核与新增额度 |
| [商品材质补充与 AI 建议](tasks/CAT-019-import-material-suggestions.md) | 缺材质状态、当前商品提示、原表与图片估计及人工采纳 |
| [缺材质商品批量识别](tasks/CAT-020-batch-material-review.md) | 整份文件一键识别、进度、部分失败重试与统一采用 |
| [材质原表优先与规格证据核对](tasks/CAT-022-material-evidence.md) | 原表优先、规格与图片对应、等价名称归一及不确定项待核对 |
| [品类识别后后台核对资料](tasks/CAT-021-category-material-review.md) | 品类优先、材质自动识别、异步编辑保护与一次确认导入 |
| [RSDP 商品图片向量](tasks/CAT-013-product-image-vectors.md) | 商品图库的索引回填、持续同步、覆盖统计和验证记录 |
| [Office 商品库智能搜款](tasks/CAT-014-office-semantic-search.md) | 文搜、图搜、筛选顺序及目录权限 |
| [Office 本地商品向量](tasks/CAT-015-office-local-product-vectors.md) | 工作区私有图片索引、存量回填和搜款 |
| [Office 本地商品关键词搜索](tasks/CAT-017-office-local-keyword-search.md) | 职员桌、高管桌等桌型的跨库搜索与去选品，编码匹配与两库联想词 |
| [排版后的款式推荐](tasks/RECOMMEND-004-style-preference-ranking.md) | 适配规格、座椅偏好卡和参考图排序 |
| [Office 本地商品选品](tasks/RECOMMEND-005-local-product-selection.md) | 本地规格推荐、手动和批量绑定、共享目录不可用时的行为 |
| [应用选品就地置灰与推荐列表保留](tasks/RECOMMEND-006-apply-in-place-applied-state.md) | 应用成功后按钮就地变灰「已应用」，推荐列表、筛选与滚动位置不刷新 |
| [职员桌柜型筛选与外延柜商品推荐规则](tasks/RECOMMEND-007-staff-desk-external-cabinet-matching.md) | 推荐区按无柜/活动柜/外伸侧柜筛选商品；严格宽度门槛、全入口一致及商品数据前提，不修改家具模块 |
| [职员工位模块后续修订记录](project-knowledge/staff-workstation-module-revision-backlog.md) | 保存镜像复制 L 桌合并问题及 14 款带柜模块的后续断链风险，不属于当前选品实施范围 |
| [Office 同款覆盖与本地报价](tasks/CAT-016-local-overlap-and-quotation.md) | 工作区整件覆盖、参考价核价、历史报价与双服务启用 |
| [新商品确认后直接上架](tasks/CAT-007-publish-on-entry.md) | 手工录入、批量导入、旧审核入口清理及在售状态 |
| [本地商品上下架与删除](tasks/CAT-023-local-product-shelf.md) | 默认上架、单件/批量上下架、已下架商品永久删除、删除后禁止同步回导与并发版本校验 |
| [个人商品收藏](tasks/CAT-008-personal-favorites.md) | 个人默认/自建分组、多选与双表持久化；交互后续由 CAT-009 扩展 |
| [项目商品收藏](tasks/CAT-009-project-favorites.md) | 悬停双按钮、统一项目/个人页签、成员与项目双重隔离及项目切换回归 |
| [收藏中心页面](tasks/CAT-010-favorites-center-page.md) | 全角色收藏入口、个人/项目收藏列表接口、收藏夹栏与项目选择器 |
| [产品库布局重排](tasks/CAT-011-product-catalog-layout.md) | 主库品类和主色筛选、响应式网格、当前目录收藏侧栏 |
| [产品库三栏目录、收藏分组与组合 AI](tasks/CAT-026-product-catalog-reference-layout.md) | 左置筛选、商品独立滚动、左右栏拖宽、独立收藏中心、分组/项目锚点菜单、原标签兼容与独立标签、真实 AI 任务 |
| [产品库三栏布局契约](project-knowledge/product-catalog-layout.md) | 滚动与容量、左右栏拖拽、收藏事实源、AI 失效及响应式约束 |
| [商品信息显示精简](tasks/CAT-013-catalog-display-simplification.md) | 商品库卡片只留名称与价格、只出现在售商品、详情显示材质隐藏来源、商品记录按角色门控 |
| [历史项目归属与账号隔离](tasks/TENANT-002-project-ownership-session-isolation.md) | 旧项目补录、无项目空状态、登录切换与浏览器缓存按账号隔离 |
| [任务模板](tasks/README.md) | 每项开发任务如何记录过程和证据 |
| [本轮文档任务](tasks/DOC-001-project-baseline.md) | 本次需求与规范整理的过程及验证 |
| [空间数据任务](tasks/GEOM-001-scene-canvas-contract.md) | 下一项核心工作如何拆分和验收 |
| [商品图片提取任务](tasks/CAT-002-workbook-image-ingest.md) | 系统导入时提取内嵌图片的实现与验证 |
| [供应商尺寸导入任务](tasks/CAT-003-supplier-size-import.md) | 供应商目录的毫米尺寸、价格和预览复核 |
| [商品图片展示任务](tasks/CAT-005-product-image-gallery.md) | 商品详情大图、缩略图与列表悬停放大查看 |
| [主项目变体尺寸归一化](tasks/SHARED-004-main-variant-dimension-normalization.md) | 主项目真实尺寸格式、单位兼容、8 并发与网络重试及真实推荐验证 |
| [单位模块删除](tasks/LAYOUT-006-delete-modules.md) | 画布选中删除、快捷键/撤销、确认失效与目录独立删除 |
| [家具多选与整组操作](tasks/LAYOUT-008-multi-furniture-selection.md) | Shift/Ctrl 点选、框选、组移/批删及边界与撤销校验 |
| [空间编辑入房与方案回归](tasks/FLOW-009-room-editing-regressions.md) | 房间方案操作、重叠确认、底图摆位与切换反馈 |
| [房间方案 Plan C](tasks/FLOW-010-plan-c.md) | 房间 Plan A/B/C 顺序创建、当前方案复制、三槽对比、确认锁定与旧数据兼容 |
| [楼层树下切换空间](tasks/LAYOUT-009-design-space-switcher.md) | 楼层下空间列表/折叠、前后选择、排版状态、家具保留与单空间隔离 |
| [从空间编辑进入产品画布](tasks/SE-020-enter-product-canvas.md) | 整层/选品步骤/顶部导航进入产品画布，内联复用交互式 3D 白模与选品链路 |
| [补产品画布内容与方案上下文](tasks/SE-R10-product-canvas-context.md) | 产品画布真实内容、项目/楼层/房间/方案上下文、刷新与返回、四态门禁与后端正式选品校验 |
| [单件家具锁定与样式粘贴](tasks/SE-R09-furniture-lock-style.md) | 单件锁定可选中查看、拦截拖动/删除/批量变换并可撤销刷新；样式复制粘贴只改约定字段、占地失败保留原对象 |
| [家具阵列与帮助菜单](tasks/SE-R11-furniture-array-and-help.md) | 家具行列阵列（默认横0纵800、打开即实时虚线预览）预览与提交一致、可撤销；帮助菜单打开真实快捷键/帮助中心/教程/反馈内容（通用图元与对齐已按用户要求撤销） |
| [自定义模块与逐件添加](tasks/LAYOUT-005-custom-and-manual-modules.md) | 本机自定义目录、尺寸/图例快照、逐件点击与旋转及不覆盖已有家具 |
| [自动排版入口与结果反馈](tasks/LAYOUT-004-apply-auto-layout.md) | 恢复旧单排后直接自动多排、当前/预估件数与实际应用状态 |
| [一键多排与空间利用](tasks/LAYOUT-003-auto-multi-row.md) | 自动横纵比较、多排、间距、轮廓约束与恢复验证 |
| [常用排布与间距初值](tasks/LAYOUT-007-arrangement-presets-and-spacing.md) | 面对面、错位排、中间通道和默认 0 mm 列间距 |
| [通道复制与连续放置](tasks/LAYOUT-051-channel-copy-placement.md) | 折叠通道列表、复制并放置与再次粘贴、连续点击放置，Esc 或右键取消 |
| [自动布局方向/靠墙二级联动与对坐主续桌分组](tasks/LAYOUT-060-auto-layout-orientation-wall-and-desk-groups.md) | 方向与靠墙位置二级下拉、职员双轴通道靠墙、对坐优先合并四人桌、预览框选整组拖动与主续桌分组 |
| [单位模块共用家具图例](tasks/LAYOUT-002-shared-furniture-legend.md) | 手动布局同源目录、毫米规格、参数化线稿与排版恢复验证 |
| [产品样式与专用排布规则](tasks/LAYOUT-010-product-style-arrangement-rules.md) | 一字/L 型职员台、屏风卡位样式、F/T/C/十字模板与规则版本 |
| [按空间用途分流排版](tasks/LAYOUT-011-space-layout-profiles.md) | 会议室单桌居中与开放办公区多排工位的流程分流 |
| [排版画布尺寸标注](tasks/LAYOUT-012-layout-dimensions.md) | 单空间画布显示空间外接尺寸、模块规格、排布总长与排间净距 |
| [排版面板操作体验](tasks/LAYOUT-013-layout-panel-ux.md) | 模块、排布、参数三步导航与紧凑操作区 |
| [推荐列表内部滚动](tasks/LAYOUT-041-recommendation-list-scroll.md) | 推荐侧栏 flex 高度约束、多候选滚轮回归与真实页面验证 |
| [应用手动调整后的排版预览](tasks/LAYOUT-042-apply-edited-preview.md) | 单模块/组合预览快照直接应用、硬约束校验、确认失效与拖动回归 |
| [原图参考与组合布局](tasks/LAYOUT-043-reference-and-mixed-layout.md) | 原图家具识别草稿确认、重叠调整后显式应用、组合搜索、通路比较及净距校验 |
| [家具识别实际空间比例](tasks/LAYOUT-053-reference-scale-context.md) | 裁图/房间毫米尺度注入提示词、比例一致性校验与无比例降级 |
| [参考按钮直调识别](tasks/LAYOUT-055-direct-reference-recognition.md) | 紫色按钮免类型选择直调 recognize、可编辑草稿、跨页恢复、显式应用与防覆盖 |
| [会议家具线稿与尺寸联动](tasks/LAYOUT-047-meeting-furniture-reference.md) | 目录图块、会议组合、桌段规格和椅数、按尺寸重新预览 |
| [L 型家具有效占地面](tasks/LAYOUT-045-l-desk-footprint.md) | 主台面 + 侧翼分块判定、内角可落椅、前后端同步 |
| [目录按空间与家具展开](tasks/LAYOUT-046-contextual-catalog-expansion.md) | 主管室/总经办/员工区等分类联动、选中椅子展开座椅 |
| [按标注修正开放分区](tasks/GEOM-008-annotated-open-zones.md) | 当前方案五处分区、比例保留、修正包及真实 API 保存记录 |
| [空间轮廓自由变换](tasks/GEOM-007-free-contour-transform.md) | 八点缩放、内部平移、等比拉角、整边推拉及视图缩放 |
| [空间边框/面积修改的内容拦截](tasks/GEOM-021-space-geometry-content-guard.md) | 逐空间撤销/清空、共享选品原子保存及校准坐标保护 |
| [沿墙轮廓修正](tasks/GEOM-006-wall-contour-correction.md) | 入口/退台完整边界、补转折点、沿墙重描与撤销恢复 |
| [删除不参与排版的空间](tasks/GEOM-010-delete-spaces.md) | 删除空间及关联内容、撤销与刷新后保持空稿；画布框选与工具栏批量删除 |
| [空间批量重命名](tasks/GEOM-022-space-batch-rename.md) | 空间核对批量模式前缀/后缀改名、锁定跳过、单次撤销与保存 |
| [尺寸校准的底图归属](tasks/GEOM-024-calibration-drawing-provenance.md) | 更换底图后的重复校准、稳定底图关联、派生继承与内容保护范围 |
| [设计画布背景与空间内部填充](tasks/UI-003-canvas-zone-fill.md) | 单空间设计画布深灰背景、浅灰内部填充层与仅描边轮廓 |
| [单空间视图隔离](tasks/GEOM-005-single-space-view.md) | 当前房间/家具隔离、底图留在总览、负坐标适屏与视图回归 |
| [空间模板与布局复用](tasks/GEOM-004-space-template.md) | 彩色整层模板、保存/读取、独立布局副本与来源版本 |
| [空间复核确认门禁与一键复核](tasks/FLOW-004-review-gate-and-batch-confirm.md) | 全部空间确认复核才能进入排版、一键复核批量确认、徽标统一 |
| [空间复核提示规则](tasks/FLOW-002-advisory-space-review.md) | 已被 FLOW-004 取代；未知比例/无效轮廓拦截结论保留 |
| [空间操作提示与工具退出](tasks/UI-001-nearby-notifications.md) | 画布操作结果、复核失败位置、提示生命周期和校准等工具退出 |
| [空间核对与设计侧栏拖宽](tasks/UI-002-canvas-panel-resize.md) | 指针/键盘调宽、宽度边界、窄屏行为与几何不变性 |
| [方案确认服务端购物车数量复核](tasks/FLOW-006-server-proposal-cart-validation.md) | 方案确认时服务端逐空间复核画布家具、购物车数量及选品关联 |
| [产品方案和确认效果图](tasks/FLOW-007-product-scheme.md) | 商品组合、房间 Plan A/B/C、楼层确认与效果图快照 |
| [产品选型入口路由与预览工具归位](tasks/FLOW-008-product-scheme-routing.md) | 统一进入产品选型、预览 footer、概念/正式效果图与 grid 工作区布局 |
| [商品库底部选品栏](tasks/CAT-013-catalog-selection-tray.md) | 产品选型到商品详情的选品动线、槽位粒度与价格展示 |
| [工装空间核对工作台](tasks/GEOM-003-space-review-workbench.md) | 原图贴合、毫米编辑、图层对照与进入排版前的复核门禁；本轮实现和模拟验证 |
| [撤销恢复键盘快捷键](tasks/GEOM-019-undo-redo-shortcuts.md) | 空间核对与产品选型的 Ctrl+Z / Ctrl+Y、输入态/弹层/忙碌态/拖动守卫及模拟回归 |
| [空间首期文档调整](tasks/DOC-002-spatial-canvas-first-phase.md) | PDF/PNG 识别、画布编辑与保存确认的首期范围和调整证据 |
| [Spatial 系统架构](../Spatial_Canvas_Engine_空间解析编辑与无限画布系统架构设计_V1.1.md) | PDF/PNG 如何成为可校准、可编辑的无限画布空间 |
| [Spatial 数据协议](../Spatial_Scene_数据协议规范_V1.0.md) | 来源、设计副本、底图变换、几何与确认版本如何保存 |
| [Spatial 实施方案](../Spatial_Canvas_Engine_前后端开发实施方案_V1.0.md) | 首期如何复用已有代码、扩展接口并验收 |
| [附件 A：几何规则](spatial/geometry-rules.md) | 房间边界、容差、局部轴与确定性操作 |
| [附件 B：接口与存储](spatial/api-storage-contract.md) | 全稿保存、删除、重试、队列和数据库键关系 |
| [附件 C：确认失效](spatial/confirmation-rules.md) | 每种操作改变哪些版本、逐空间与整体如何确认 |
| [附件 D：真实样本](spatial/recognition-validation.md) | 自动识别与人工修正如何分别测量和验收 |
| [API Schema](contracts/spatial-api.schema.json) / [完整报文](contracts/spatial-api.examples.json) | 首期设计稿接口的机器可读结构与正反用例 |
| [本轮契约附件任务](tasks/DOC-003-spatial-contract-attachments.md) | 六项优化的落地和文档/schema 验证证据 |
| [外部流程参考评估](development-workflow-assessment.md) | vibe-coding-cn 中哪些方法适用于本项目 |

## 启动

基础设施通过项目根目录的 `docker compose up -d --build --wait postgres cad-parser` 启动（PostgreSQL 和 CAD 解析服务）。前端和 Java 后端在本地启动；前端默认访问 `http://localhost:8082` 后端。

本地开发时，在项目根目录执行：

```bash
cd frontend
pnpm install
pnpm dev --port 3001
```

> 端口 `3000` 通常被本地 RSDP 服务占用，本应用固定使用 `3001`。访问 `http://localhost:3001/`。

前端默认检查登录会话。没有有效会话时会先显示登录页，登录后返回原访问地址。仅本地开发服务器可通过 `VITE_AUTH_ENABLED=0` 显式启用免登录开发模式。实际使用时，Java 后端需开启 `RSDP_AUTH_ENABLED=true`，配置见[登录任务](tasks/AUTH-001-user-login.md)。

## 页面与流程

顶部导航为「产品库、项目工作台、空间编辑、产品画布、提案册、全案清单」，右侧为用户信息入口；顶栏不显示项目/楼层上下文、图纸文件名、空间模板入口或项目导航展开按钮。工作台进入当前项目总览，可返回列表切换项目。创建项目后进入首层项目总览并上传识别图纸。侧栏保留项目与楼层树、导入记录和按权限显示的账号操作，窄屏可折叠。

| 步骤 | 页面 | 路由 | 说明 |
|---|---|---|---|
| 1 | 项目工作台 | `/workspace/project-bench`、`?view=overview&floorId=…` | 分别进入项目列表和当前楼层总览；带楼层 `floorId` 的旧 `?floorId=…`、`?view=drawing` 地址重定向到对应楼层总览，仅 `?view=drawing` 回到项目列表。CAD/PDF/PNG 在总览逐层上传，默认手动点击「识别图纸」，PDF 可选页 |
| 2 | 空间编辑 | `/canvas?floorId=…` | 空间核对、毫米编辑、比例校准、空间模板及排版入口；楼层图纸识别进行中只显示识别状态，不显示画布；产品选型复用 `/canvas?mode=design&view=products&floorId=…&zoneId=…` |
| 3 | 产品画布 | `/product-canvas?floorId=…&zoneId=…` | 默认进入 3D 编辑，确认视角后切至 `render=concept`；产品选型的正式生成与记录进入 `render=formal`，可带 `previewId` 定位历史图。刷新保留预览，沿用空间复核和只读限制 |
| 4 | 提案册 | `/proposal-book?floorId=…` | 查看当前楼层方案与提案内容 |
| 5 | 全案清单 | `/proposal?floorId=…` | 查看当前楼层的家具配置、数量与报价，核对选品后确认方案 |

旧地址 `/` 会跳转到项目工作台项目列表；携带 `floorId` 时进入对应楼层总览。空间总览与布局选品共用 `pages/canvas.vue`，通过 `mode` 查询参数切换工作模式；独立 `pages/product-canvas.vue` 复用同一 `WhiteModelPreview` 和 Office 画布数据。旧 `/spatial-canvas` 地址转到 `/canvas`。

切换项目或楼层后，顶部各设计入口使用新楼层 ID。界面在新楼层加载完成后显示空间和清单。旧的无 `floorId` 地址继续使用当前选中楼层。

- **空间核对**：`SpaceReview` / `SpatialCanvas` 共用来源到世界、世界到屏幕变换；左侧紧凑空间项与画布、右侧属性联动，双击空间名或在右侧点击“编辑”可改名，尺寸、净面积、复核状态与比例校准集中在右侧维护。仅选中空间显示顶点和真实尺寸，底图细节保留。识别候选/重叠疑点以提示行标记；空间复核状态徽标统一为「需修正 / 待复核 / 可用 / 复核失效」，全部空间确认复核（单个或「一键复核」）后才能进入家具排版；未知比例或不可计算轮廓仍需先处理。前端入口/刷新与后端保存使用相同规则，复核凭据只能由服务端签发。
- **单空间设计**：画布只显示当前房间真实轮廓、归属家具及局部标注/参考图；整层底图、其他房间和无归属内容留在总览。自动居中适屏，切换、缩放及调整视口不改变几何或家具归属；已校准尺寸显示毫米。右侧三段式工作台提供「自动布局 / 产品选型 / 款式推荐」：自动布局按识别房间类型和多选功能品类生成组合排版（推荐不限制后续选品，单选保留原排布，多选按组合而非尽量排满）；产品选型提供完整内置/自定义图例和手动摆放，已排家具在画布中调整；确认后再按模块真实尺寸匹配商品。柱、门洞净空、窗和禁放区统一在设计画布工具栏的「建筑标注」中创建和编辑，空间总览保留显示但不再提供编辑入口；通道通过相邻“通道”图标添加，列表默认折叠且单条展开，点击「复制并放置」后连续点击放置，也可通过快捷键或「再次粘贴」复用快照，Esc 或右键取消；排版继续共用同一份约束。

没有可访问项目时，经销商主号可新建项目。普通账号点击「项目与楼层」可看到「请联系经销商创建项目并分配给你」。接口失败显示错误和重试。登录、退出使用完整页面跳转，项目选择、画布、识别任务和原图缓存按账号与楼层隔离。楼层没有空间时，可上传图纸识别或在画布上手动画区。

### 商品资源

| 页面 | 路由 | 说明 |
|---|---|---|
| 商品库 | `/products` | 同一列表浏览、搜索和分页。公共库开启时混排 RSDP 商品和本地商品，关闭后显示本工作区的本地商品；支持八类高级筛选 |
| 本地商品 | `/products/local` | 卡片浏览，支持按名称和厂内型号搜索。主号与获授权成员可录入和导入 Excel |
| 本地商品详情 | `/products/local/:productId` | 查看、切换和放大商品图片，读取尺寸、颜色和材质，支持切换多条规格。主号与获授权成员可进入编辑 |
| RSDP 商品详情 | `/products/:rspuId` | 采用与本地商品相同的图片和规格布局，可查看报价、在售状态、包装数据及来源记录 |
| 导入记录 | `/products/import-records` | 按 Excel 文件查看 Office 已保存的商品，授权成员可直接进入 Excel 导入 |

商品库通过 Office 的 `/api/v1/products/browse` 获取当前工作区可见的两类商品。公共库开关对工作区全员生效，本地商品照常显示。主号可在「工作区账号」授予员工商品录入与编辑权限。主号与获授权员工可编辑、单条保存或确认 Excel 导入。启用后台接入后，RSDP 按批次建单并逐商品审核。公共库商品改价和上下架由 RSDP 管理。配置和验证见 [INTEG-003](tasks/INTEG-003-office-product-review.md)。

品类按目录分类路径或本地分类编码筛选。颜色筛选使用公共商品主色和本地商品有效规格颜色，未标注的商品仍可在全部范围内浏览。本地与公共商品共用个人收藏、项目收藏和自选组合入口。关闭公共库后仍可收藏本地商品和保存规格组合。窄屏可展开右侧栏，完整分组和跨项目浏览进入收藏中心。

「导入记录」以 Office 保存回执为准。同一份 Excel 预览确认后的多个处理批次合为一条，可按文件名搜索并打开已保存的商品详情。工作区主号可查看本工作区记录，员工可查看本人记录。「早期导入记录」折叠保留了原有历史查询。

本地商品按工作区累计最多 5000 件。Excel 导入页显示录入占用率、剩余名额及勾选后预计占用。模板和供应商原表均可调整选择。手工新增使用同一额度。

八类高级筛选（产品等级、空间类型、产品分类、材质、颜色、尺寸、桌脚、收纳）由后端 browse 链路在公共库快照上计算：选项计数基于当前搜索的基础集，公共库部分固定只统计在售商品，零计数选项禁用；「全部筛选」内嵌面板（商品区｜筛选面板｜收藏栏）点选立即应用、保持打开多选，失败保留旧列表；尺寸按主库真实宽度分布的 7 个区间筛选，选项不显示商品计数；高级筛选生效时仅匹配公共库商品。见 [CAT-012](tasks/CAT-012-smart-search-filter.md)。


商品页区分加载中、空数据、筛选无结果和请求失败。请求失败或正在加载时，统计显示 `—`，不会误显示为 0；接口错误放入可展开的技术详情。

## 核心功能

- 五入口工作区导航、项目总览和按权限展示的侧栏操作
- 空间核对：选择、平移/滚轮缩放、矩形毫米尺寸和异形顶点编辑、撤销、本地草稿恢复、原图/设计轮廓/原始识别/尺寸图层对照
- 空间核对 → 家具排版：逐个确认或使用「一键复核」完成全部空间复核后，点击「进入家具排版」；直接 URL 和 store 动作也受同一门禁约束
- 设计模式 Agent 对话与按区域商品推荐（演示数据，未接真实服务）
- 整体方案清单：按空间分组、预算分布、CSV 导出
- 浏览器本地草稿持久化（`localStorage`）

## 验证

空间核对专项回归（先 `pnpm build`，自动启动/关闭独立生产预览，模拟接口）：

```bash
pnpm e2e:space-review
```

覆盖底图/轮廓同变换、缩放不改几何、毫米编辑/撤销、图层开关、两点校准、L 形顶点拖动、刷新恢复、CAD Y 轴与偏移、复核确认门禁（未确认拦截/一键复核/徽标统一/确认后刷新恢复排版）、比例与非法轮廓校验及移动布局。截图位于 `screenshots/space-review/`，均为演示或模拟数据。实际验证结果及剩余边界见 [GEOM-003 记录](../docs/tasks/GEOM-003-space-review-workbench.md)。

多边形泡泡图草稿专项（先 `pnpm build`，自动启动/关闭独立生产预览，拦截全部 API）：

```bash
pnpm e2e:annotation-polygon
```

覆盖空间核对页与产品选型页共用的闭合半透明预览、最近边插点、8px 顶点命中、3px 拖动阈值、move/grabbing 光标、非法拖动提示且保持最后有效位置、越界恢复按下点位并提示、拖动后精确撤点，以及新建/重绘期间 Ctrl+Z 只撤点不触发全局撤销、完成后恢复全局撤销和保存/刷新/取消重绘。该脚本不生成截图，属于模拟 UI 回归，不代表真实后端或业务验收。详见 [GEOM-016](tasks/GEOM-016-layout-boundary.md)。

空间模板：校准实际比例后，在画布底部点击“生成空间模板”，查看彩色分区、名称与面积。可命名后保存到项目、选择历史模板、导出 JSON，或基于模板进入排版。改动草稿会提示模板需要更新；使用历史模板会创建独立布局副本，当前草稿可撤销。直接进入排版先捕获本地模板，只有明确保存成功才显示远端已保存。数据库迁移见 [GEOM-004](../docs/tasks/GEOM-004-space-template.md)。

```bash
pnpm e2e:templates
```

该专项自动启动独立生产预览，拦截全部接口；验证预览、异形/面积、保存失败/幂等、历史复用、撤销/刷新及过期响应。截图在 `screenshots/space-template/`。模板保留的孔洞/建筑层若超出现有兼容排版能力，会明确提示并保留导出，不静默丢弃。

尺寸读取与比例确认专项回归（先 `pnpm build`，自动启动/关闭独立生产预览，全部接口模拟）：

```bash
pnpm e2e:dimensions
```

右侧“图中尺寸自动校准”支持读取/重新读取、点击标注对照底图、切换无单位标注的 mm/cm/m 解释及确认应用。候选不会自动改变尺寸；应用后可直接进入家具排版，复核疑点按需修改。测试覆盖确认/撤销/重复应用、编辑保留/刷新、冲突及异步过期保护。截图位于 `screenshots/dimension-calibration/`；真实调用结果与剩余边界见 [RECOG-003](../docs/tasks/RECOG-003-dimension-calibration.md)。

项目总览图片/PDF 上传专项测试（先执行 `pnpm build`，脚本自动启动并关闭独立测试预览服务，使用模拟接口）：

```bash
pnpm e2e:vision
```

覆盖单图选择、批量拖放拒绝、格式校验、换图/刷新与 IndexedDB 持久化、PDF 指定页码、已有空间识别前覆盖确认/取消、识别结果应用及识别失败反馈；不调用真实百炼。

构建：

```bash
pnpm build
```

楼层参考图专项（先 `pnpm build`，自动启动/关闭独立生产预览，全部接口模拟）：

```bash
pnpm e2e:floor-references
```

覆盖上传/保存/失败恢复/只读权限，以及弹层单列、实际画布高度与 resize、10 图内部滚动、末尾图片可达、当前图片悬停预览与移出关闭、原图新窗口链接。该结果不属于真实后端或数据库验收。

端到端冒烟测试（前端服务已启动，使用模拟接口）：

```bash
MOCK_API=1 pnpm e2e:smoke
```

脚本覆盖项目工作台、空间核对、单空间设计、加购和整体方案，并在 `screenshots/` 下保存截图。

账号归属与切换专项（先 `pnpm build`，自动启动独立生产预览并模拟接口）：覆盖无项目空状态、接口失败、创建项目、多账号切换、旧草稿负责人迁移、IndexedDB 隔离及过期响应：

```bash
pnpm e2e:workspace-isolation
```

双流程回归测试（使用接口拦截，不需要后端，不写入真实商品）：

```bash
pnpm e2e:workflows
```

覆盖模块切换、设计上下文恢复、商品搜索/筛选/分页/详情、模板下载、导入确认/部分失败/跳过/请求重试、本地历史、错误/空状态和窄屏布局。截图保存于 `screenshots/workflows/`。
工作流脚本已迁移到新筛选契约与后端分页 mock，完整回归通过。另有筛选专项 `pnpm e2e:product-filters`（拦截 API），覆盖弹层草稿/取消、标签单删、快捷下拉同步、确定失败保留与重试、过期响应、refresh 参数与移动端弹层布局。空间核对由专项与隔离冒烟独立验证。

产品选型布局与底部选品栏专项（先执行 `pnpm build`，脚本自动启动独立生产预览并拦截 API）：

```bash
pnpm e2e:product-scheme
pnpm e2e:catalog-selection
```

前者覆盖桌面 grid、排版操作双列、窄屏 footer 可达及概念/正式效果图等流程；后者覆盖选品上下文、分组/补选/替换、缓存价格优先和快照回退。两者均不替代真实后端、商品源或业务验收。

画布家具长按径向菜单、产品替换、产品组合/解除组合、产品上锁及组合旋转/镜像联动：先执行 `pnpm build`，再运行纯函数与选品模拟回归：

```bash
pnpm test:furniture-product-groups
pnpm test:furniture-product-locks
pnpm e2e:product-scheme
```

产品组合与上锁仅保存在浏览器 localStorage，按工作区与楼层隔离，不写入服务端；3D 锁定回归由 `pnpm e2e:white-model` 覆盖。详见 [LAYOUT-008](tasks/LAYOUT-008-multi-furniture-selection.md#2026-12-23-测试补全与修复)。

如未安装 Playwright 浏览器，可设置 `PLAYWRIGHT_EXECUTABLE_PATH` 为本机 Chrome/Chromium 可执行文件路径。`BASE_URL` 和 `OUT_DIR` 可覆盖测试地址与截图目录。

原设计流程冒烟测试也可使用 `MOCK_API=1 pnpm e2e:smoke` 隔离真实后端，避免受到现有项目状态影响或修改真实画布与方案。

空间核对批量重命名：勾选空间后在右栏点击「重命名」添加前缀或后缀；先执行 `pnpm build`，再运行纯函数与模拟 UI 验证：

```bash
pnpm test:space-batch-rename
pnpm e2e:space-batch-rename
```

设计画布区域填充：先执行 `pnpm build`，再运行 `pnpm e2e:canvas-zone-fill`（API 模拟），核对深灰背景、浅灰内部填充独立图层、真实轮廓、仅描边轮廓与指针穿透。

## 与正式项目的边界

本应用尚未包含：

- 已验收的 CAD/PDF/PNG 识别到画布完整流程；当前 CAD 已有真实服务调用，图片/PDF 已接入 Qwen，真实样本与校准仍需验收
- 保留真实多边形、统一世界坐标及数值尺寸编辑的完整空间模型
- 空间确认 → 排版确认 → 商品推荐 → 方案确认 → 效果图的完整阶段控制
- 真实 LLM / Agent 服务调用
- 真实商品库存、价格与供应链
- 用户鉴权、权限与多人协同

项目、画布、购物车和会话已接入本地 Java 后端与 PostgreSQL，浏览器本地持久化用于保留草稿。后续可继续接入 RSDP 的识别、Agent 和权限服务。

单空间视图专项：先 `pnpm build`，再 `pnpm e2e:single-space`。使用模拟 API 检查房间/家具隔离、L 形与负坐标适屏、缩放、拖动、标注归属、切换/刷新及返回总览数据保留；截图默认输出 `/tmp/rsdp-single-space/`，见 [GEOM-005](../docs/tasks/GEOM-005-single-space-view.md)。

单位模块使用与手动布局一致的 9 类、28 种可见办公家具图例（共享目录及 `ManualFurnitureGlyph` 线稿），支持常用规格和自定义毫米宽深（兼容排版器最小 10mm）。新模块实例可不绑定商品，保留图例 ID、空间及空间模板归属；画布缩放保持线稿可读，旧商品家具仍兼容。先 `pnpm build`，再 `pnpm e2e:furniture-modules` 运行全目录/线稿一致性、尺寸、排版与恢复专项，全部 API 模拟，截图默认保存到 `/tmp/rsdp-furniture-modules/`。参见 [LAYOUT-002](../docs/tasks/LAYOUT-002-shared-furniture-legend.md)。

一键排版默认“自动优化”：比较横纵方向，以房间宽深生成多排并整体居中，预览件数/排数；“单排”仍可显式选择。间距设置可调排间净距、离墙距离、同排间距，默认 900/0/0mm（产品初值，非规范承诺）。只有点击一键排版才替换当前空间家具，参数随新实例刷新/撤销恢复。使用家具完整外包占地核对轮廓，L 桌缺口不参与塞放其他家具；尚不覆盖门窗/出入口与完整通达性校验。算法验证：`pnpm test:auto-layout`（Node 22.13+ 内置 TypeScript 擦除）；UI：构建后 `pnpm e2e:auto-layout`（API 模拟）。见 [LAYOUT-003](../docs/tasks/LAYOUT-003-auto-multi-row.md)。

自动排版入口修正：恢复旧“单排”后，主按钮“一键自动排版”仍直接生成自动多排；需要单排/背靠背/矩阵/沿边时，使用对应的“应用…方案”按钮。当前已放置与当前方式预估分别显示，未应用时保留旧家具并提示；应用后反馈实际件数。几何/图例/尺寸不同也视为尚未应用，主操作固定可见、参数区域可滚动。构建后使用 `pnpm e2e:auto-layout` 复测旧单排恢复及实际应用，详见 [LAYOUT-004](../docs/tasks/LAYOUT-004-apply-auto-layout.md)。

自定义与逐件添加：点击“＋ 新增单位模块”，填写名称、从按家具类别分组的图例下拉选择办公家具图例并设置毫米宽深/可选高度，保存到“我的模块 · 本机”；可编辑/移除目录，已摆家具保留各自模块快照。自定义目录在当前浏览器保存，已放置实例随既有画布保存。选好模块后点击“添加到画布”，在空间中连续点击放置；R 或“旋转 90°”切换朝向，Esc/“结束逐件添加”退出。检查真实轮廓、离墙和家具间距，拒绝越界/重叠且保留旧家具；成功添加使当前空间排版待确认，可撤销。先构建后 `pnpm e2e:custom-modules` 验证，API 全部模拟，见 [LAYOUT-005](../docs/tasks/LAYOUT-005-custom-and-manual-modules.md)。

删除单位模块：在单空间画布选中家具，点击右上“删除选中模块”，或按 Delete/Backspace；可用工具栏“撤销”恢复。删除使当前空间排版待重新确认，其他空间及单位模块目录保留。自定义目录卡片有“删除”按钮，仅删除本机目录项，已摆家具保留；可点“撤销删除目录模块”恢复最近一次目录删除（当前页面会话）。输入框及打开的弹窗会拦截画布删除快捷键。构建后 `pnpm e2e:delete-modules` 使用模拟 API 回归，见 [LAYOUT-006](../docs/tasks/LAYOUT-006-delete-modules.md)。
