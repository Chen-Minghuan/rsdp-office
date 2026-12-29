# RENDER-028 生图执行、交付与生成策略解耦

2026-12-27，工作区，后端重构和本地模拟验证完成。接续 [RENDER-026](RENDER-026-shared-render-scheduler.md) 和 [RENDER-027](RENDER-027-openai-download-recovery.md)。

## 目标与验收

输入为原预览请求、协议声明及实际生图结果，输出保持原模型目录、任务快照、状态和图片。仅重构 Java 后端，不改配置、数据库或前端。

- 同步协议按声明和实际交付形式决定补下载；模拟新协议验证一次提交、下载失败后只补下载。异步协议仍轮询后直接下载。
- 模型不依赖业务生成参数；验证 A/B/C/D/E、固定机位、保留排版、软装、种子和提示词增强约束。
- 校验旧路由与快照、接口字段、幂等和审核兼容性，执行 Java 专项、全量测试和文档检查。真实供应商联调另行授权。

## 实现与边界

- `RenderImageModel.Factory` 声明执行方式和延期下载支持，`Result.deliveryType()` 按成功结果判定，内联优先。缺图失败，非成功状态不解释为已交付。补下载仍要求保存的协议、请求模型名、地址匹配；远程轮询保留旧名称兼容。见[协议接入](../render-configuration.md#后端配置)。
- `RenderGenerationPolicy` 保留原始参数用于幂等核对，重复提交不重新解析模型。新任务根据有效生成策略准备图片和清单，协议只接收 `promptExtend` 和 `seed`。`ModelOption` 在目录和快照投影原有字段；历史审核仍读已存的 `background`。

## 验证记录

- 首轮 78 项有 1 项新断言失败：快照读取会规范化数值，目录中的整数节点与快照小数节点类型不同。测试改为用同一规则规范化目录后比较，未修改快照处理逻辑。
- JDK 21：`mvn -f backend/pom.xml "-Dtest=RenderGenerationPolicyTest,RenderPreviewServiceTest,RenderImageModelRegistryTest,RenderImageModelResolverTest,DashScopeImageModelTest,MiniMaxImageModelTest,OpenAiImageModelTest,TtapiImageModelTest,RenderPreviewFilesTest,RenderTaskSchedulerTest,RenderPreviewPostgresTest" test`，97 项，96 通过，1 跳过，0 失败、0 错误。模拟 `studio` 同步协议使用真实路由解析和任务状态机，429 后累计一次生成、两次下载、零次远程轮询；关闭延期下载时直接保存结果。未配置 `RSDP_TEST_POSTGRES_URL`，隔离库测试跳过。
- `mvn -f backend/pom.xml test` 构建成功，1167 项，1023 通过，144 跳过，0 失败、0 错误。静态检查确认提交、补下载和路由解析不按 OpenAI 名称分流，模型接入层不再引用业务生成参数。新增链接及 `git diff --check` 通过。
- 未运行前端构建和 UI 回归，未做真实数据库、供应商或 CDN 联调、部署与业务验收。下一步可在授权环境核对真实结果地址、失败恢复及历史任务。
