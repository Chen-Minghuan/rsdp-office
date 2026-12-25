# RENDER-023 生图模型统一接入层

状态：部分实现，Java 测试适配待完成
更新日期：2026-12-25
基线/交付版本：工作区，未提交
关联：RENDER-015、RENDER-019、RENDER-021、[生图配置](../render-configuration.md)

## 目标与验收

仅重构效果图弹窗对应的生图接口和调用链。以配置的模型 ID、供应商连接和协议选择统一 Client；将模型能力返回给弹窗；保留三种现用模型的生成、任务查询、图片落盘、历史显示和提示词行为。

- [x] 新增模型注册表、协议 Client 工厂和能力描述。
- [x] 现有 DashScope、MiniMax、TTAPI/OpenAI 网关进入统一提交/结果路由。
- [x] 弹窗用能力字段控制构图、软装、逐件审核和状态文案。
- [x] 当前生图提示词迁移到 Markdown 资源。
- [ ] 适配既有 Java 服务测试夹具并通过 Java 全量测试。
- [ ] 真实供应商联调和真实账号业务验收。

## 实施与验证

- `providers` 每个供应商统一配置连接、协议、密钥、地址与 `models` ID 列表。模型 ID 同时作为界面显示名和请求的 `model` 参数；相同供应商的多个模型共用一个协议 Client。`application.yml` 不再重复配置顶层 Qwen、`mini-max` 和 `ttapi`，Java 绑定保留旧字段作为迁移回退。
- 统一调用契约收敛到 `RenderImageClient`；DashScope、MiniMax、Gemini 和 OpenAI 兼容协议由具体 Client 直接实现，移除仅做转发的 `RenderImageModelAdapter` 及四个 Adapter 包装类。
- 模型目录直接逐项返回所有已启用且本地连接配置完整的模型，不因供应商相同或有变体而隐藏模型项。
- 不再配置全局默认模型；打开弹窗后保持未选择，用户选定模型前不能生成。旧 `RSDP_RENDER_MODEL` 不再用于效果图选择。
- 任务快照保存模型能力与提交协议信息，轮询使用快照核验当前路由。TTAPI 原生协议统一命名为 `gemini`，OpenAI 中转协议统一命名为 `openAI`，旧 `ttapi` 快照保留兼容读取。
- `pnpm build` 通过；`pnpm e2e:render-preview` 通过，使用模拟 API；mock 模型显示名与配置模型 ID 一致。
- `mvn -f backend/pom.xml -DskipTests compile` 使用 Java 21 运行；当前工作区仍有既有 Lombok/实体编译错误，未得到成功构建。
- `mvn -f backend/pom.xml -DskipTests test-compile` 失败：现有客户端与 `RenderPreviewServiceTest` 仍调用重构前构造器及模型选项 API，需迁移测试夹具；该结果不代表生图链路行为测试通过。
- `mvn -f backend/pom.xml -Dmaven.test.skip=true spring-boot:run` 启动成功并完成 Spring/数据库初始化，`http://localhost:8082/actuator/health` 返回 200；未登录访问模型接口返回 401（符合权限门禁）。启动检查进程已停止。
- `git diff --check` 通过；尚未做真实生图或账号登录后的模型列表联调。
- 默认选择已移除：`/models` 不返回 `defaultModel`，前端不按列表顺序自动选中第一个模型。

## 交付与下一步

核心路径和前端已改造，但 Java 测试兼容和全量行为验证未完成，不能标记已验收。下一步改造 `RenderPreviewServiceTest` 与三个模型客户端测试，补注册表配置/变体/协议测试后运行 Java 全量测试。
