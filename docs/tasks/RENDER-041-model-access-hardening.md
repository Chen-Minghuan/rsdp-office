# RENDER-041 生图及商品定位接入层修复

状态：已编码待真实验收。2026-12-30，基线 `bc35fa08`，首轮修复 `77fe87b4`，本次两轴评审与测试补全为未提交工作区，接续 [#145](https://github.com/Chen-Minghuan/rsdp-office/pull/145)、[#146](https://github.com/Chen-Minghuan/rsdp-office/pull/146)。

## 范围和验收

- F01–F03：对已保存效果图按审核字段合并，不能覆盖并发定位；正式及概念多图在队列领取后重新核验原账号、设计、商品和租约，失效不提交；上游报错不回显原文。
- F04–F07：同一次响应优先有效内联图；旧装修选品任务可手动定位；矛盾能力阻止启动；读图失败保留定位报告及原有效框。
- F08–F09：同步模型必填、部署示例、旧会话保护和文档，统一连接校验及推理参数归一化，保持审核预算。沿用原协议、模型 ID、任务快照及表结构，不调整图纸识别或提示词内容；评审补全仅将生图提示词片段移至 classpath。
- 分别运行 JDK 21 模拟测试、隔离 PostgreSQL、前端构建及模拟 UI、Compose 和文档检查。真实模型费用、供应商兼容性、定位准确率另行授权验收，见 [RENDER-036](RENDER-036-product-location.md)。

## 实施与决策

- F01：普通审核仅合并本次新增字段，写回前加行锁并比对状态、图片和内容哈希。审核与定位交错时保留已写入的批次、框和新审核，见[架构契约](../architecture.md)。
- F02：标准队列在内存保留原始用户名和用户 ID，工作线程退出时恢复原上下文。正式任务复核全案及确认，概念预览核对目标空间及已选商品，目录请求在事务外执行；无关空间变化不单独取消概念任务。锁内校验与实际外部调用之间非分布式事务，不承诺撤销已发出的请求。
- F03–F04：OpenAI 使用本地分类报错及合法请求 ID；在同一次返回的图片容器中优先选择可解码内联图，再使用实例允许的 HTTPS 地址，下载阶段仍单独核验。不重发生成请求。
- F05–F07：按 `35b9b45b` 保存的角色、原始模型 ID 和绑定兼容历史三图；拒绝明确冲突的模式。保留排版须启用逐件审核，Nano Banana 装修选品至少四图，注册时检查。先解析定位实例再加载成图和编号图，读图失败也写 `requests`。
- F08–F09：更新[生图配置与 API](../render-configuration.md)、TypeScript 类型和部署示例；旧会话无模型 ID 时停止默认选模及自动重放，需另选模型并确认新任务。共享 HTTPS 校验、推理参数归一化，移除 Qwen 未使用的三参数审核入口，保留 4096 Token。

## 验证记录（2026-12-30）

| 环境 | 命令与结果 | 覆盖边界 |
| --- | --- | --- |
| JDK 21，修复前复现 | `mvn -f backend/pom.xml test "-Dtest=RenderPreviewServiceTest#standardQueueRechecksBillingAndRestoresActor+ordinaryAuditDoesNotReplaceConcurrentChanges+legacyDecorUsesOriginalRolesAndBindingsWithoutNewMetadata,OpenAiImageClientTest,RenderImageModelRegistryTest"`：30 项，15 失败、0 错误 | 复现审核覆盖、排队失效仍提交、历史任务资格、混合图片、网关报错及能力冲突 |
| JDK 21，修复中专项 | `mvn -f backend/pom.xml test "-Dtest=RenderPreviewServiceTest,RenderProductLocationServiceTest,RenderLocationModelResolverTest,OpenAiVisionModelTest,RenderImageModelRegistryTest,RenderImageModelResolverTest,OpenAiImageClientTest,RenderTaskSchedulerTest,RenderPreviewFilesTest,RenderPreviewPostgresTest,RenderGenerationPolicyTest,RenderProductAuditServiceTest,OpenAiImageModelTest,MiniMaxImageModelTest,TtapiImageClientTest,TtapiImageModelTest,DashScopeImageModelTest,RenderImageHttpClientTest,RenderPromptCompilerTest,QwenVisionClientTest"`：282 项，281 通过、1 跳过、0 失败、0 错误 | 模拟模型；未设置隔离库 URL，数据库用例后续单跑 |
| JDK 21，最终全量 | `mvn -f backend/pom.xml test`：1360 项，1207 通过、153 跳过、0 失败、0 错误 | 含后续追加的过期执行者和数据库用例；环境型跳过不作为联调证据 |
| 隔离 PostgreSQL | 临时 `postgres:16-alpine`、回环随机端口及随机 schema，`mvn -f backend/pom.xml test -Dtest=RenderPreviewPostgresTest` 与最终 `mvn -f backend/pom.xml surefire:test -Dtest=RenderPreviewPostgresTest` 均 2 项通过，无跳过 | 真实 MyBatis、事务和行锁，模型及商品目录模拟。覆盖并发写入定位批次与审核合并、重复执行、设计失效不再提交、迁移重放及下载持久化；临时容器已移除 |
| 前端构建 | `frontend/` 下 `pnpm build` 通过，有既有重复导入和依赖弃用警告 | 不等同于独立类型检查 |
| Chrome，模拟 API | `pnpm e2e:render-preview`、`pnpm e2e:scheme-render-entries`、`pnpm e2e:workflows` 通过 | 缺模型 ID 的旧会话、确认取消不提交、明确选模、重定位不生图及失败保留；非真实供应商 |
| Chrome，模拟冒烟 | `MOCK_API=1 pnpm e2e:smoke` 失败：`frontend/scripts/e2e-smoke.mjs:290` 的 `functional-category-workstation` 不可见，点击等待 30 秒超时 | 空间编辑步骤阻塞，未改范围外的页面或断言；需由该流程另行核对 |
| 配置与文档 | `docker compose -f compose.yaml config --quiet`、`docker compose -f compose.deploy.yaml config --quiet` 通过；`config --format json` 核对两份 `office-backend` 各 5/5 项定位变量，使用测试占位值。`git diff --check` 和新增相对链接检查通过 | 未启动部署。六份变更文档全篇检查发现 `status.md` 中三个基线旧锚点与标题不匹配（LAYOUT-052、FLOW-008、WORKSPACE-006），未越界改动。未执行独立 lint/typecheck |

## 2026-12-30 两轴评审与测试补全

- Standards：`RenderPromptCompiler`、`RenderImagePrompt`、`RenderVisualTaskPrompt`、`RenderProductAppearancePrompt` 仍内嵌整段提示语，违反[开发规范](../development.md#2-代码与模块约定)。新增 `PromptBundle`，将带键动态片段集中到 `resources/prompts/render/render-text.properties`，内部仍通过 `PromptResources` 以 UTF-8 加载；Java 仅填充业务变量。`RenderPreviewService` 职责较多及 `modelRoute` 使用 `JsonNode` 是后续结构改进建议，本轮不顺带拆分异步业务或改快照契约。
- Spec：对“前一文本节点为 URL 时，后续文本节点的内联图被跳过”的疑似缺陷补了混合 `content` 回归。该用例在修改生产代码前即通过：`ImageCandidates.addText` 会先扫描内联图，再处理 URL 保留逻辑，因此疑似缺陷不成立，未据此改动解析器。路由隔离、HTTPS、错误脱敏、异步身份/版本复核及历史定位未发现新的功能性缺口。
- 新增 `PromptBundleTest` 验证 UTF-8、参数和换行加载及缺键失败；`OpenAiImageClientTest` 覆盖 URL 文本节点之后出现合法 `data:image` 时仍优先内联。基线全量复测为 1360 项、1207 通过、153 跳过，与上表一致。

| 环境 | 命令与结果 | 覆盖边界 |
| --- | --- | --- |
| JDK 21，提示词与混合响应专项 | `mvn -f backend/pom.xml test "-Dtest=PromptBundleTest,RenderPromptCompilerTest,OpenAiImageClientTest"`：18 项通过，0 失败、0 错误 | 模拟响应；验证资源加载和既有提示词断言 |
| JDK 21，本轮最终工作区 | `mvn -f backend/pom.xml test`：1362 项，1209 通过、153 跳过、0 失败、0 错误 | 新增 2 项 `PromptBundleTest`；环境型跳过和真实供应商验收不变 |
| Nuxt / Chrome，模拟 API | `frontend/` 下 `pnpm build`、`pnpm e2e:render-preview`、`pnpm e2e:scheme-render-entries`、`pnpm e2e:vision` 均通过；构建保留既有重复导入和依赖警告 | 模型选择、图纸上传/识别、概念/正式入口和历史定位；非真实供应商。根目录误执行一次 `pnpm build` 因无该 script 失败，随后在正确目录通过 |
| Compose 本轮复核 | 未执行：包含测试密钥环境变量的配置检查命令被自动权限检查拦截 | 不重复或绕过拦截；上表既往 Compose 结果保留，但不作为本轮新证据 |
| 文档与差异 | `git diff --check` 通过；6 份本轮变更 Markdown 的相对链接检查无失效 | 未配置独立 lint/typecheck，未执行；CAD 无改动，未运行 .NET 测试 |

## 交付和后续

升级前检查能力冲突，等待在途任务结束或核对平台记录。无新增数据库结构；代码可回退至 `bc35fa08`，不要重放提交结果未知的任务。未发布、未调用真实收费供应商。后续在授权环境验证四类生图协议及同名实例路由、历史下载与定位、Vision 两种连接模式的推理参数、Token 和费用，并用获准标注样本核对定位准确率、召回率和 IoU。模拟和隔离数据库结果不代表业务验收。
