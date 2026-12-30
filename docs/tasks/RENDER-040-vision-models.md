# RENDER-040 家具定位 Vision 模型接入

状态：已编码待验证
更新日期：2026-12-30
负责人：张伟旭
基线/交付版本：基线 `66674aa9`；主体实现 `00f5f6fc`；评审修复与测试补全 `9ba9a082`；[PR #146](https://github.com/Chen-Minghuan/rsdp-office/pull/146) 合入 `bc35fa08`。后续文件读取失败诊断见 [RENDER-041](RENDER-041-model-access-hardening.md)。
关联：[RENDER-036 商品定位与审核解耦](RENDER-036-product-location.md)、[RENDER-037 商品定位（历史）](RENDER-037-gemini-product-location.md)、[效果图配置](../render-configuration.md#家具定位-vision-模型)、[架构契约](../architecture.md)

## 目标与验收

触发：装修选品成图完成（或历史任务手动点击「重新定位」）后执行商品定位，整图、局部补查与手动重定位使用配置的 Vision 模型实例。
结果：显式配置 `rsdp.render.product-hotspots.model-id`（`RSDP_RENDER_LOCATION_MODEL_ID`）时只使用该 Vision 实例；留空时沿用原 `gemini-nano-banana-3` OpenAI 生图网关连接调用 `gemini-4-hydrogen`。定位失败不静默回退到其他实例，快照诊断完整且脱敏，旧有效结果保护规则不变。

范围：只迁移装修选品成图的商品定位。生图模型目录、Qwen 质量审核、图纸识别、前端、接口与数据库结构不变。真实模型定位准确率与费用不属于本地模拟验收范围。

- [x] 验收项 1：协议、实例注册与路由隔离。按协议注册实例 ID；重复 ID、空请求名、非法 ID、未注册协议阻止启动；同名不同 ID 绑定不同连接；显式选择的实例缺失、停用、缺密钥或非 HTTPS 地址时返回 `UNAVAILABLE` 且不借用生图凭据、不改用其他实例（模拟 HTTP 单元测试）。
- [x] 验收项 2：请求与响应契约。`OpenAiVisionModel` 发送 Bearer 鉴权、提示词在前的有序 PNG `image_url`、`json_object`、`max_tokens` 与 `reasoning_effort`（`off` 不发送）；仅接受 `finish_reason=stop` 且可解析为 JSON 对象，业务侧自行校验两张输入图与 `items` 数组；`length` 返回 `TOKEN_LIMIT`，各 HTTP/网络/空响应/非法格式映射到文档约定原因，诊断不含提示词、密钥、base64、原始响应或推理文本（模拟 HTTP 单元测试）。
- [x] 验收项 3：定位编排与旧结果保护。同批次整图与最多两次局部补查复用同一解析实例；手动重定位使用当前配置，不自动补算或重发；保留 `product-hotspots-v2` 与失败/过期保护（模拟单元测试）。
- [x] 验收项 4：配置与部署传递。默认 YAML 绑定正确且不泄露密钥；`compose.yaml` 与 `compose.deploy.yaml` 传递五项定位环境变量（`RSDP_RENDER_LOCATION_MODEL_ID`、`RSDP_VISION_OPENAI_MODEL`、`RSDP_VISION_OPENAI_BASE_URL`、`RSDP_VISION_OPENAI_API_KEY`、`RSDP_RENDER_LOCATION_REASONING_EFFORT`）。
- [ ] 验收项 5（待真实验收）：使用获准真实样本核对实例、模型、Token 消耗、网关对推理参数的支持及人工标注框准确率；核对 `RSDP_RENDER_LOCATION_REASONING_EFFORT` 在各目标网关的实际支持情况。真实付费调用未执行。

## 现状与依赖

- 原有 `GeminiVisionClient` 已删除并迁移为 `service/vision` 下的通用接入层：`VisionModel` / `VisionModel.Factory` / `OpenAiVisionModel` / `VisionModelRegistry` / `VisionModelResolver` / `VisionRequest` / `VisionResult` / `VisionFailure`。
- `VisionProperties` 新增 `models`（`rsdp.vision.models.<protocol>`）注册表，与生图 `rsdp.render.open-ai` 和图纸识别连接字段相互独立；`application.yml` 默认提供 `gemini-hydrogen`（启用，需独立地址与密钥）与 `qwen-vision`（默认停用示例）两个条目。
- `RenderLocationModelResolver` 负责显式 Vision 实例选择及留空模型 ID 时按生图实例匹配 Nano Banana 的 OpenAI 兼容连接。
- 依赖：目标网关支持 OpenAI 兼容 `POST /v1/chat/completions`、多图输入、Bearer 鉴权与 `response_format=json_object`；真实调用依赖部署环境注入密钥，本任务未注入真实密钥。

## 实施步骤

- [x] 明确输入输出、协议与快照诊断字段契约
- [x] 实现 Vision 接入层、注册/解析器与定位服务迁移，删除旧 `GeminiVisionClient` 及旧测试
- [x] 更新配置样例、Compose、渲染配置文档、架构契约、README 与进度表
- [x] 完成 `/code-review` 两轴评审，修复评审发现的失败诊断字段缺口并补测试
- [ ] 获准样本的真实网关与人工标注框验收（后续进行）

## 决策与过程

| 日期 | 发现/决定 | 原因或证据 | 对下一步的影响 |
| --- | --- | --- | --- |
| 2026-12-30 | 接入层与定位业务分离：通用层解析任意 JSON 对象，`items` 与双图校验留在定位业务 | 保持协议层可复用，不为单一业务绑定输出结构；见 `OpenAiVisionModelTest.acceptsSingleImageAndGenericJsonWithoutItems` | 新协议只需实现 `VisionModel.Factory` 与 `VisionModel` |
| 2026-12-30 | 留空 `model-id` 走兼容模式，显式选择不回退 | 保持旧部署默认行为，同时避免显式配置错误时静默用错计费网关 | 文档明确两种模式配置边界 |
| 2026-12-30 | 本机直接执行 `mvn -f backend/pom.xml test` 失败：Maven 使用环境变量 `JAVA_HOME=D:\Java\jdk-17`（JDK 17），而 `pom.xml` 要求 Java 21，报 class file version 65.0、0 项测试运行 | `java -version` 为 21，但 `mvn -version` 显示 runtime 为 `D:\Java\jdk-17`；改用 `JAVA_HOME="D:/Java/jdk-21"` 后正常 | 已在 `development.md` 注明 JDK 21 前置条件；复测均显式指定 JDK 21 |
| 2026-12-30 | 两轴评审（Standards / Spec）确认主要缺口为失败路径 `requests` 诊断字段不完整，另有 `modelName` 空值隐患；「同 ID 已停用首项遮蔽有效次项」风险不成立，因为 `RenderImageModelRegistry` 启动即拒绝重复 ID | 缺失实例、旧网关缺失、图片预检失败、`items` 非法等未发 HTTP 或早期分支缺 `modelId`/`reasoningEffort`/`elapsedMs`，失败报告 `model` 未按文档回退请求名 | 补齐 `VisionModelResolver`、`RenderLocationModelResolver`、`OpenAiVisionModel` 与 `RenderProductLocationService` 报告组装，并新增 5 个测试（另有 4 处断言增强） |

## 验证记录

| 日期 | 版本/环境/样本 | 命令或操作 | 结果及证据 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-30 | 工作区（JDK 17 Maven 环境） | `mvn -f backend/pom.xml test`（未指定 `JAVA_HOME`） | 失败（非代码失败）：surefire 报 class file version 65.0，`Tests run: 0`，exit 1 | 需在 JDK 21 下执行 |
| 2026-12-30 | `00f5f6fc` 基线复测，JDK 21 (`JAVA_HOME=D:/Java/jdk-21`)，模拟 HTTP，无真实付费样本 | `JAVA_HOME="D:/Java/jdk-21" mvn -f backend/pom.xml clean test` | 通过：共 1336 项，1184 通过、152 跳过、0 失败、0 错误（`clean test` 与 Surefire XML 汇总一致） | 152 项跳过为既有环境型测试（如 PostgreSQL 集成测试）；未做真实模型调用 |
| 2026-12-30 | 同一基线复测，JDK 21，模拟 HTTP | `docker compose -f compose.yaml config` 与 `docker compose -f compose.deploy.yaml config`（测试值 `test-loc`/`test-vl`/`https://vision.test`/测试密钥/`low`，并为 deploy 提供必填 `RSDP_AUTH_SECRET`、`POSTGRES_PASSWORD` 测试值） | 两份配置均解析通过且五项定位环境变量全部正确传入后端环境；未启动容器 | 未验证容器实际运行 |
| 2026-12-30 | 评审修复后工作区，JDK 21，模拟 HTTP | `JAVA_HOME="D:/Java/jdk-21" mvn -f backend/pom.xml test -Dtest='OpenAiVisionModelTest,RenderLocationModelResolverTest,RenderProductLocationServiceTest,RenderProductAuditServiceTest,RenderPreviewServiceTest,RenderImageModelRegistryTest,QwenVisionClientTest'` | 通过：共 218 项（原 213 + 新增 5），0 失败、0 错误 | 新增覆盖：不可用 settings 不发 HTTP、推理强度/默认 ID 归一、非 stop 与非文本 content 及超大图拒绝、缺失旧网关空 `modelName` 与 `modelId` 诊断、图片预检/未知实例/`items` 异常完整诊断 |
| 2026-12-30 | 文档与差异检查 | `git diff --check`；变更 Markdown 相对链接与锚点检查 | `git diff --check` 无空白错误；变更文档相对链接无失效 | 独立 lint/typecheck 未配置，未执行；前端无改动，未执行 `pnpm build` 与 UI 回归 |

| 2026-12-30 | 评审修复后工作区，JDK 21 (`JAVA_HOME=D:/Java/jdk-21`)，模拟 HTTP | `JAVA_HOME="D:/Java/jdk-21" mvn -f backend/pom.xml test` | 通过（exit 0，`BUILD SUCCESS`）：共 1341 项，1189 通过、152 跳过、0 失败、0 错误 | 152 项跳过为既有环境型测试；未配置真实密钥、未发真实付费请求，真实模型与样本验收未执行 |

## 交付与下一步

变更文件：
- 新增 `service/vision/`（8 个类）与 `RenderLocationModelResolver`；删除 `GeminiVisionClient`。
- 修改 `VisionProperties`（新增 `models`）、`RenderProperties`（`ProductHotspots.modelId`）、`RenderPreviewService`（传 `renderModelId` 与 `modelRoute`）、`RenderProductLocationService`、`application.yml`、`.env.example`、`backend/docker-compose.yml`、`compose.deploy.yaml`。
- 新增/调整对应单元测试（评审后进一步补齐失败诊断、边界与配置异常用例），更新 `README.md`、`architecture.md`、`render-configuration.md`、`development.md`、`status.md` 与本任务文件。

验收结论与剩余限制：
- 本地模拟验证通过，状态为「已编码待验证」，不得视为真实模型业务验收通过。
- PR #146 合并时，`gemini-hydrogen` 实例需要独立地址与密钥，`qwen-vision` 默认停用。当前默认配置见下方。
- 下一步：按 [RENDER-036](RENDER-036-product-location.md) 使用获准样本在隔离环境配置真实网关密钥，核对模型名、推理参数支持、Token 消耗与人工标注框 IoU/中心偏移，再决定是否进入已验收。

## 2026-12-30 共用中转站

- [后端配置](../../backend/src/main/resources/application.yml) 将 `RSDP_RENDER_OPENAI_BASE_URL` 和 `RSDP_RENDER_OPENAI_API_KEY` 集中绑定到 `rsdp.open-ai-gateway`。内置 Nano Banana、默认 Hydrogen 定位和标准图片/PDF 识别共用。定位默认绑定 `gemini-hydrogen` 实例，显式空 ID 可保留旧路由。定位专用地址和密钥需成对覆盖。旧中转变量继续供内置生图和定位兼容使用。
- `mvn -o -f backend/pom.xml test` 共 1346 项，1197 通过、149 跳过、0 失败。新增测试覆盖默认与自定义网关、独立配置缺项及旧配置。两份 Compose 配置用测试值验证了默认实例、显式空值和自定义实例。
- 使用同一张合成场景及其编号图调用现有中转站的 `gemini-4-hydrogen`。以 `medium` 推理强度提交两张 PNG，HTTP 200，返回合法的 F1 归一化坐标。真实项目样本准确率、容器运行和完整业务验收待验证。

## 2026-12-30 统一连接引用

参考 [Magpie 的供应商与用途绑定](https://usemagpie.ai/docs/zh/start)和 [CC Switch 的供应商字段管理](https://github.com/farion1231/cc-switch/blob/main/docs/user-manual/en/README.md)。Office 由 `rsdp.open-ai-gateway` 解析共用中转站，模型通过 `use-shared-open-ai-gateway` 引用它。内置 Nano Banana、默认 Hydrogen 和 Gemini/GPT 图纸识别使用同一套配置优先级。百炼继续使用独立连接。图纸模型、识图模型和生图协议各自保留既有选择及调用契约。

定向 Java 测试 211 项通过。全量 Java 测试 1,391 项，1,241 项通过，150 项跳过，0 失败。测试用模拟 HTTP 验证中转站供图纸识别使用、独立连接缺项时的隔离及原生生图协议的配置限制。未调用真实网关。
