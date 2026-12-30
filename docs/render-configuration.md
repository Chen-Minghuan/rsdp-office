# 单空间 AI 效果图

更新日期：2026-12-30。空间效果图可选 `gemini-nano-banana-3`（默认走 OpenAI 兼容中转，可另配 TTAPI 专用协议）、MiniMax H3 和 Qwen Image。各模型使用当前空间和家具参考图，结果由后端保存为 PNG。

## 使用方式

1. 在 `/canvas` 进入单空间设计，校准实际比例并摆放家具。
2. 进入 **产品画布**，调整 3D 机位并点击 **确认视角**，保存成功后在同页右侧选择 **生成模型**。确认视角不会自动提交生图。可选填补充偏好，常规任务的装修风格、材质和灯光由模型根据空间决定。`gemini-nano-banana-3` 和 MiniMax H3 的常规任务使用立体场景图的固定机位。
3. 点击 **生成效果预览**。系统先保存当前排版，再提交立体参考、平面图和可用的商品板。`gemini-nano-banana-3` 和 MiniMax H3 复用前端白模几何，离屏导出固定机位立体场景，配合带 F 编号与朝向箭头的实例平面图及带 F/P 对应关系的商品板。浏览器无法导出时，后端提供简化结构图。精简提示词携带实例选款、实算间距和生成约束，另存一张带 F 标记的立体图供审核使用。
4. 项目成员等待生成时可返回继续编辑，重新进入预览后会读取历史任务并查询进行中的任务。系统管理员巡查可手动刷新已保存的记录。任务完成后可查看参考布局、自动核对结果、生成耗时并下载图片。

**概念效果预览** 允许从尚未确认排版、尚未选商品的模块生成。完成楼层选品后，可先在 **全案清单** 确认楼层，再从产品选型底部点击 **生成方案效果图**，跳转产品画布并核验当前确认版本。**生成记录** 和历史缩略图也进入正式预览。按 Esc 或点击返回按钮，概念预览回到 3D，正式预览回到原空间的产品选型页。
空间必须有有效毫米多边形，家具必须有有效实际尺寸、位置和朝向；后端检查当前版本、快照一致性、越界与重叠。单次最多 100 个家具模块。
图中的家具数量、位置和款式仍需对照排版核对；未提供的层高、门窗、材质由模型补充，不能当作已有建筑信息。演示空间的快照保留 `evidenceKind=DEMO`。

### 装修选品商品框（RENDER-036）

实际模型名为 `gemini-nano-banana-3`、选择「装修底图＋已选商品」且上传实例投影的任务，在结果区支持平移、缩放，分别开关已定位与待核对圆点（橙色外环）。名称和单价默认随圆点显示，工具栏「不显示家具信息」只隐藏名称和单价，可再次点击恢复。悬停圆点或卡片预览紫色虚线定位框，左键锁定，点击另一件切换，点击商品画布外解除。右键查看商品快照详情，点击画布内空白只收起详情。名称来自当时快照，单价为当前楼层目录中该规格的可见价格，缺价显示「待报价」。商品清单也可查看详情，无可用框和最终冲突只进清单。下载仍为无标记 PNG。见 [RENDER-038](tasks/RENDER-038-product-markers.md)。

新任务分别发起一次 Qwen 质量审核、一次 Vision 整图定位；密集场景最多追加两次局部定位，可能增加视觉调用费用。`auditPending` 和 `locationPending` 独立轮询，截止时间为入队起 11 分钟，超时后不自动重试。队列满或识别不可用仍保留图片。历史任务不自动补算；在保有原始素材与绑定的任务上，由有编辑权限的用户点击工具栏「重新定位」（无商品画布时为图下「重新定位商品」）确认后，只触发定位调用，不生图、不审核。旧图缺投影时仅展示候选。成功可切换本次/上次结果，失败或无框保留已有有效结果。

[RENDER-041](tasks/RENDER-041-model-access-hardening.md) 兼容缺少 `modelRoute.modelName` 或 `promptMetadata.mode` 的老记录：必须是原 `gemini-nano-banana-3`、装修选品来源、具备底图、匹配地址的编号图和商品板，并在重定位时校验原始家具与商品绑定。已明确为其他模型或模式、保留排版替代图不适用。仅读取旧素材，不批量修改历史记录。原图或编号图读取失败为 `UNAVAILABLE`，双图预检不通过为 `REQUEST_REJECTED`；保留已知实例、预算、推理参数、耗时，不填虚构的 HTTP 状态、请求 ID 或 Token 数。

#### 家具定位 Vision 模型

在 [application.yml](../backend/src/main/resources/application.yml) 的 `rsdp.vision.models.open-ai` 注册实例，`rsdp.render.product-hotspots.model-id` 选择实例。每个批次的整图与局部共用一个实例；历史重新定位按当前配置选择。Vision 实例不进入生图列表，也不更改图纸识别和 Qwen 审核。见 [RENDER-040](tasks/RENDER-040-vision-models.md)。

**保持旧部署**：`RSDP_RENDER_LOCATION_MODEL_ID` 留空时，仍用 `gemini-4-hydrogen`，不读取独立 Vision 实例。按生图任务的实例 ID 复用 `rsdp.render.open-ai` 下 `gemini-nano-banana-3` 的整组连接，沿用下文的旧变量兼容规则。TTAPI 专用协议及旧 `gemini` 路由使用 ID 为 `gemini-nano-banana-3` 的 OpenAI 实例，不使用 TTAPI 直连密钥。

**切换到独立实例**：在后端环境中设置以下变量，密钥由部署环境注入。重启 Java 后端；Compose 环境变更需重建后端容器。只有显式选择该实例时才会使用下列地址、密钥和模型名。

```dotenv
RSDP_RENDER_LOCATION_MODEL_ID=gemini-hydrogen
RSDP_VISION_OPENAI_MODEL=gemini-4-hydrogen
RSDP_VISION_OPENAI_BASE_URL=https://your-gateway.example.com
RSDP_VISION_OPENAI_API_KEY=your-api-key
```

`model-name` 是上游请求名，`model-id` 是 Vision 内唯一的实例 ID，`model-label` 为可选名称；后二者省略时取请求名。同名模型可用不同 ID 绑定不同连接。默认 `qwen-vision` 示例已停用，使用前需启用并核实 DashScope 网关兼容性。覆盖 Spring 列表时需提供完整列表。重复 ID、空请求名和未注册协议阻止启动。选中实例缺失、停用、缺密钥或地址无效时定位不可用，不借用生图凭据、不改用其他实例。

当前适配 OpenAI 兼容 `POST /v1/chat/completions`，基地址须为 HTTPS，已有 `/v1` 时不重复追加。模型需支持 Bearer 鉴权、多图、`json_object` 输出和下述预算。提示词后依次发送成图和 F 编号图。快照 `requests` 的 `modelId` 为使用的实例 ID（兼容模式为原网关 ID，实例未注册时也为所请求的实例 ID），`protocol` 为 `openAI`，`requestedModel` 与 `model` 分别记录请求名和返回模型（未返回时用请求名）；配置解析或图片预检失败等未发出 HTTP 的诊断同样补齐上述已知字段及 `reasoningEffort`、`elapsedMs`。

`RSDP_RENDER_LOCATION_REASONING_EFFORT` 仅控制商品定位，默认 `medium`，可设 `low`、`medium`、`high` 或 `off`。`off` 代表不发送 `reasoning_effort`，并不保证关闭上游模型推理。如果网关拒绝此参数，设置 `off` 并重启后端后可手动重定位，不自动重发。是否支持及实际推理强度以网关为准。

每次按本次目标数 N 计算 `max_tokens`：整图 `8192 + 200 × N`，限制为 16384～32768；局部 `4096 + 200 × N`，限制为 8192～16384。25 件整图上限为 16384，不代表实际消耗。推理可能计入输出，增加上限可能增加费用和耗时。`finish_reason=length` 返回 `TOKEN_LIMIT`，不解析残缺结果；空正文、格式异常、鉴权失败、限流、请求被拒、超时、服务不可用分别对应 `EMPTY_RESPONSE`、`INVALID_RESPONSE`、`AUTH_FAILED`、`RATE_LIMITED`、`REQUEST_REJECTED`、`TIMEOUT`、`UNAVAILABLE`。针对失败原因核对配置后再手动重试。

可选配置前缀 `rsdp.render.product-hotspots`：`min-iou=0.35`、`max-center-offset=0.35`（相对预计框对角线）、`min-area-ratio=0.4`、`max-area-ratio=2.5` 用于分级；`duplicate-iou=0.90` 判重复框。`dense-threshold=12` 按已选实例数触发按需补查；`max-region-requests=2`（0 禁用，上限 2）；`region-padding=0.15` 为四边扩展比例。配置不是实测准确率。验收见 [RENDER-036](tasks/RENDER-036-product-location.md)。

### 单图软装预览

选择 **gemini-nano-banana-3** 或 **MiniMax H3**，将 **出图方式** 切到 **单图软装预览（试验）**。选择浅灰商务或暖木自然，并按需勾选绿植、墙饰、线性灯。布局放不下时会略过相应元素。点击 **生成软装预览**。AI 生成失败时，页面直接展示已保存的装修底图。`gemini-nano-banana-3` 任务失败且已配置 MiniMax H3 时，可点击 **改用 MiniMax H3 生成**，按当前布局和该任务的软装设置提交一次新任务。

请求使用 `view=AUTO`、固定机位 `sceneReference` 和 `decoration`。其中 `theme` 为 `slate` 或 `oak`，软装开关为 `plant`、`wallAccent`、`linearLights`。浏览器需要可用的 WebGL 来导出底图。单图结果标为软装概念图，正式方案入口发起时仍绑定该确认版本。用 **标准多图** 对照商品或生成正式款式参考。实际对照见 [RENDER-021](tasks/RENDER-021-decor-render.md)。

已有选品的空间可选 **装修底图＋已选商品**。前 3 张输入相同：图1 按当前空间在 localStorage 保存的 3D 机位（`/product-canvas` 点击「确认视角」写入 `rsdp-office:product-canvas-camera-view:…`）离屏渲染的 Three.js 装修底图，保留所选装修风格饰面和绿植/墙饰/线性灯软装；未保存机位或缓存无效时回退默认 3D 取景机位并在预览页提示。图2 为与图1 同机位的 F 编号图（前端把家具顶面中心按同一透视相机投影为像素锚点 `sceneReference.labelPoints` 传入，后端校验后按后端 F 编号映射绘制徽章）。图3 为商品参考板。该方式沿用 `promptMode=CONCISE_V11` 及 `referenceMode=GUIDE_PRODUCT`。单图历史可直接切换到这项设置，再点击生成；标准多图、单图软装预览和 Qwen 保留排版仍使用原固定 45° 底图。

`model-name: gemini-nano-banana-3` 的装修选品任务另发 **图4：平面核对图**，`max-references` 须至少为 4。模型目录由 `capabilities.decorOrientationPlan` 标识该策略，与实例 ID、显示名无关。图4箭头和提示词按同一快照逐件确定椅子、沙发面向、办公桌坐人侧、柜门和前台正面；仅有布局轴向的家具不标正面。MiniMax H3 保持三图。历史展示按 `generationImages` 中实际的 `FURNITURE_BINDING_GUIDE` 与 `SEMANTIC_PLAN` 判断，不追溯改写。见 [RENDER-031](tasks/RENDER-031-decor-orientation.md)。

装修单图和普通三图装修选品明确写入底图主题、勾选和未勾选项，保留墙地材质、配色、纹理方向和分缝。仅润饰已有勾选项，不补画底图里缺失的软装。标准多图没有装修勾选上下文。

仅上述 Gemini 四图装修选品按指定主题重设环境材质、配色和光照，保留墙地几何和分缝，商品颜色及材质仍以商品板为准。浅灰商务（`slate`）指定灰色方块地毯、浅灰白墙、中性白光（约 4000K）；暖木自然（`oak`）指定浅橡木地板、米白墙、暖白光（约 3500K）。色温仅作视觉参考。优先强化已有勾选项，仅当空间允许时少量补充缺失的勾选项。不得遮挡商品或占用通道。所有装修模式全不选时均明确禁止新增软装，线性灯开关不限制环境光。新四图任务使用 `decor-orientation-v4-structured`，取代 [RENDER-033](tasks/RENDER-033-gemini-decor-style.md) 的旧版提示词。

## 后端配置

`rsdp.render` 下的 `dashscope`、`minimax`、`ttapi`、`open-ai` 分别是模型列表。每项必填 `model-name`（上游请求名），可选 `model-id`（全局唯一，创建任务时提交的 `model`）和 `model-label`（界面名称），省略时都取 `model-name`。同一个上游模型走两个地址时至少为其中一个设置不同的 ID，建议两个名称也便于区分。例如：

```yaml
rsdp:
  render:
    open-ai:
      - model-name: gemini-nano-banana-3
        model-label: Gemini Nano Banana 3
        base-url: ${RSDP_RENDER_OPENAI_BASE_URL:https://ai2.tokenspace.net.cn}
        api-key: ${RSDP_RENDER_OPENAI_API_KEY:}
        sample-group: NB3
        alternate-format: minimax
        max-references: 16
      - model-id: banana-3-backup
        model-name: gemini-nano-banana-3
        model-label: Gemini Nano Banana 3（备用）
        base-url: ${BACKUP_BASE_URL:}
        api-key: ${BACKUP_API_KEY:}
        max-references: 8
```

`GET /api/v1/office/projects/{projectId}/render-previews/models` 返回 ID、显示名、格式和能力，不返回密钥或地址。`open-ai` 对外仍用 `openAI`。停用（`enabled: false`）或连接配置无效的模型不列入目录。可逐项设置 `max-references`、`decoration`、`decor-products`、`preserve-layout`、`instance-audit`、`seed`，省略时采用协议默认能力。重复 ID、缺少请求名、超出协议能力或旧的 `providers` 配置会阻止启动。新协议需增加类型化列表、注册入口及 `RenderImageModel` 和 Factory 实现。

部署前检查生效能力（包含省略字段的协议默认值）：`preserve-layout=true` 要求 `instance-audit=true`；上游请求名 `gemini-nano-banana-3` 开启 `decor-products` 要求 `max-references` 至少为 4。冲突时启动失败，按错误中的实例 ID 和字段修正，不能靠静默关闭能力继续启动。默认配置无需修改，不回写历史能力快照。

协议 Factory 必须声明 `executionMode()`：`LOCAL_SYNC` 使用本地共享调度器，`REMOTE_ASYNC` 提交远程任务后轮询。模型目录和快照保留 `capabilities.background`，前者为 `true`，后者为 `false`。同步协议若能按原路由安全重下图片，可声明 `supportsDeferredDownload()` 并实现受限下载；默认关闭。这些声明不是 YAML 配置项。详见 [RENDER-028](tasks/RENDER-028-generation-policy.md)。

**旧部署迁移**：将 `rsdp.render.providers.<format>.models` 的每个字符串改为对应协议列表下的一项 `model-name`，复制原连接、能力、采样组和备用格式到各项，原 `openAI` 改用 `open-ai`。不改原 ID 时无需显式填写 `model-id`。内置配置已迁移，沿用[原地址与密钥环境变量](../backend/src/main/resources/application.yml)。Spring 配置覆盖列表时需提供完整列表。移除旧 `RSDP_RENDER_MODEL`、`RSDP_RENDER_TTAPI_PROTOCOL`，不按域名推断协议。没有默认模型，每次新建请求都必须明确选择模型，不自动切换备用地址。

### gemini-nano-banana-3（OpenAI 中转 / TTAPI 专用生图）

在 Java 启动环境或 `~/.config/rsdp-office/render-openai.properties` 中设置以下变量并重启后端。Docker Compose 从部署环境读取同名变量。地址须为有效的 HTTPS 地址。

```properties
RSDP_RENDER_OPENAI_API_KEY=你的密钥
RSDP_RENDER_OPENAI_BASE_URL=https://ai2.tokenspace.net.cn
```

仅内置中转项在两个新变量都为空时回退到 `RSDP_RENDER_TTAPI_BASE_URL` 和 `RSDP_RENDER_TTAPI_API_KEY`（继续加载 `render-ttapi.properties`）。只设新地址不会使用旧密钥；只设新密钥使用默认地址 `https://ai2.tokenspace.net.cn`。迁移自定义地址时请同时更新两项。覆盖整个列表后需自行提供完整连接。模型所在列表决定请求方式，只修改地址不会切换接口：

- `openAI`：强制使用 OpenAI 兼容接口，地址为 `{baseUrl}/v1/chat/completions`（`baseUrl` 已以 `/v1` 结尾时直接拼接 `/chat/completions`），请求头 `Authorization: Bearer <key>`。配置绑定不区分大小写，运行时和快照统一写成 `openAI`。
- `ttapi`：TTAPI 专用协议，提交 `POST {baseUrl}/gemini/image/generate`、查询 `GET {baseUrl}/gemini/image/fetch?jobId=…`，请求头 `TT-API-KEY: <key>`。这不是 Google Gemini 原生 `generateContent`，项目未接入后者。默认中转地址不支持 `/gemini/image/*`。

直连默认关闭（`ttapi: []`），仅设置直连环境变量不会开启。要与中转并存，在 `rsdp.render` 下配置以下列表并单独设置直连密钥。已有直连任务需保留其原 ID 和请求地址；与中转重名时调整另一项的 ID。

```yaml
ttapi:
  - model-id: banana-3-direct
    model-name: gemini-nano-banana-3
    model-label: Nano Banana 3（TTAPI 直连）
    base-url: ${RSDP_RENDER_TTAPI_DIRECT_BASE_URL:https://api.ttapi.org}
    api-key: ${RSDP_RENDER_TTAPI_DIRECT_API_KEY:}
    sample-group: NB3
    alternate-format: minimax
    max-references: 16
```

弃用的 `gemini` 列表仅映射到 `ttapi`，两列表同时非空会阻止启动。新快照的 `modelRoute` 写入 `format` 与 `modelName`；历史 `format` 或 `protocol` 为 `gemini`、`ttapi` 时均按 `ttapi`，`openai` 按 `openAI` 处理，缺少请求名时沿用原 ID。轮询核对提交地址、格式和请求名，不匹配时需恢复原配置，不自动重发生图。已完成记录不回写。

**OpenAI 兼容模式行为**：提交后返回 `SUBMITTING`，通过[共享调度器](#后台生图调度)执行同步请求（HTTP 超时 5 分钟）。使用 `chat.completions` 多模态消息、`stream=false`，文本追加横向 3:2 画幅要求，参考图按顺序传入 `image_url`。结果兼容 `message.images`、`content` 数组、Markdown 图片、Base64、HTTPS 地址以及 `data[].b64_json`。保存 PNG 后置为 `SUCCEEDED`，再异步补写审核（`auditPending`）。异常不自动重发，快照不一致保留为历史预览。

**下载和限额**：OpenAI 默认仅允许实例基地址域名，TTAPI 额外允许 `cdn.ttapi.io` 和 `cloudflarer2.ttapi.io`。如网关返回独立 CDN，可逐项添加 `allowed-image-hosts: [cdn.example.com]`，只接受精确域名。仅 HTTPS 默认端口或 443，不跟随重定向，不转发凭据。TTAPI 提交和查询各限 35 秒；两协议请求体上限 64 MiB、响应上限 2800 万字节。图片上限 2000 万字节、2000 万像素。

密钥生效后，概念预览和正式方案的「生成模型」列表会显示 **gemini-nano-banana-3**，并排在列表第一位。首次进入预览页默认选中列表第一个模型（当前为 **gemini-nano-banana-3**），生成前仍可改选其他模型。Qwen 的 Direct 改写和固定种子实验仍需选择 Qwen，`gemini-nano-banana-3` 不支持这两项参数。

参考 [TTAPI 生图](https://docs.ttapi.io/api/en/gemini/generate.md)和[任务查询](https://docs.ttapi.io/api/en/gemini/fetch.md)（仅 `ttapi` 适用）。

### MiniMax H3

在启动环境或本机 `~/.config/rsdp-office/render-minimax.properties` 中指定以下配置，重启 Java 后端即可生效。

```properties
RSDP_RENDER_MINIMAX_API_KEY=你的MiniMax密钥
RSDP_RENDER_MINIMAX_BASE_URL=https://api.minimax.cn/v1
```

中国站使用 `https://api.minimax.cn/v1`，国际站使用 `https://api.minimax.io/v1`。密钥需要和账号所在站点对应，并开通 H3 图片编辑权限。该密钥独立于百炼的识别、商品理解和自动核对配置。

新任务通过 `POST /v1/images/edits` 按顺序传入 45°结构图、平面图和可用的商品参考板。H3 默认使用精简提示词，请求一张 1536×1024 PNG。模型始终启用自己的提示词增强，旧的 Qwen Direct 和固定种子实验需要切回 Qwen 运行。

提交后端任务后，前端轮询现有预览接口。每个 H3 模型 ID 默认最多并行处理两个请求，并受共享调度器的全局限制。结果直接保存为本地 PNG。图片就绪后可下载，自动核对完成后更新同一条记录。连接结果未知时，可根据平台记录判断是否需要重新提交。旧 Qwen 任务继续使用原百炼站点和密钥查询。

参考 [MiniMax 图片编辑官方接口](https://platform.minimax.cn/docs/api-reference/image-generation-h3-edits) 和 [MiniMax 国际站文档](https://platform.minimax.io/docs/api-reference/image-generation-h3-edits)。

### 后台生图调度

OpenAI 兼容模式和 MiniMax 在单个 Java 进程内共享工作线程。新版软装（含 TTAPI）的备图、编译和提交也使用该额度；远程等待、定时查询不占用生图线程。标准多图和保留排版仍先准备素材，远程异步提交不进入该队列。多副本各自计数；共用同一账号的多个模型不会合并额度。

| `rsdp.render.scheduler` 下的配置 | 环境变量 | 默认值 |
| --- | --- | ---: |
| `max-concurrency` | `RSDP_RENDER_MAX_CONCURRENCY` | 6 |
| `default-model-concurrency` | `RSDP_RENDER_MODEL_CONCURRENCY` | 2 |
| `queue-capacity` | `RSDP_RENDER_QUEUE_CAPACITY` | 10 |
| `queue-timeout-seconds` | `RSDP_RENDER_QUEUE_TIMEOUT_SECONDS` | 900 |

在 `open-ai` 或 `minimax` 的具体列表项添加 `max-concurrency: 4` 可单独覆盖默认模型上限。模型额度按 `model-id` 计数，未显式指定 ID 时使用 `model-name`，不自动借用其他模型额度。全局上限、模型上限和等待秒数必须为正，模型上限不能超过全局上限。容量为 0 时无空位立即失败，负值禁止启动。修改配置后重启后端。

等待队列按提交顺序挑选有额度的任务；额度用完的模型不阻塞其他模型。等待和执行均显示 `SUBMITTING`，快照 `generationTiming` 记录 `queuedAt`、`queueDeadlineAt`、`executionStartedAt` 和 `queueWaitMs`（毫秒）。排队不占用执行租约，领取后 OpenAI 为 10 分钟，MiniMax 为 12 分钟。队列已满、等待超时或参考图校验失败会返回 `FAILED`，不会向供应商提交。

标准多图领取后复核原账号、编辑权限、参考图、目标空间与执行租约。正式生成复核全案目录和确认，概念预览仅核对目标空间已选商品（允许未选品，不因无关空间变动单独取消）。复核失败不提交生图，任务标为 `FAILED`；已经发送的供应商请求不可撤回。

正常停机拒绝新任务并将等待任务标为失败，最多等待运行任务 30 秒；两套 Compose 为后端预留 40 秒停机时间。异常退出不会恢复内存队列，下次成员查询时按等待截止时间或执行租约处理。提交结果未知时应先核对供应商记录，不自动重试或切换模型。

### 百炼 Qwen

生成模型选 Qwen 后可选择「保留排版」。此模式用固定机位白模、实例定位图和商品板约束家具，并对生成结果逐件检查桌面分缝及家具结构。审核有疑问时展示保留 3D 家具与位置的配色预览，Qwen 原图可展开比较。历史 Qwen 成图可点击「逐件复核」。详见 [RENDER-022](tasks/RENDER-022-qwen-preserve-layout.md)。

沿用 `~/.config/rsdp-office/vision.properties` 的本机配置导入，或在 Java 启动环境变量中填写：

```properties
DASHSCOPE_API_KEY=你的百炼密钥
RSDP_RENDER_BASE_URL=https://dashscope.aliyuncs.com/api/v1
```

| 配置 | 说明 |
| --- | --- |
| `DASHSCOPE_API_KEY` | 已有识别密钥默认同时供生图使用；账号需开通对应模型和地域权限 |
| `RSDP_RENDER_API_KEY` | 可选独立生图密钥；不需要时省略，显式空值不会回退 |
| `RSDP_RENDER_BASE_URL` | 百炼**原生 API** 基地址，末尾到 `/api/v1`；与识别的 `/compatible-mode/v1` 不同 |
| `RSDP_RENDER_STORAGE_DIRECTORY` | 本地图片目录，默认 `uploads/render-previews`；由后端提供 `/uploads/render-previews/**` |

支持业务空间专属地址，例如 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1`；新加坡地址为 `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/api/v1`（旧地址 `https://dashscope-intl.aliyuncs.com/api/v1`）。密钥与地域需对应。
生图配置独立于 `DASHSCOPE_BASE_URL` 和 `RSDP_VISION_URL`，修改后重启后端；不替换现有 Qwen-VL 识别模型。
Compose 已传入生图配置并为默认图片目录配置独立持久卷。手动部署同时备份数据库和图片目录。后端在读取 `/uploads/render-previews/**` 时按预览记录所属楼层核验读取权限，再流式返回已保存的图片。

「下载图片」使用登录会话读取已保存的 PNG，不会重新生图。本地开发允许 `http://localhost` 和 `http://127.0.0.1` 的不同端口携带凭据读取效果图，前后端请使用相同主机名；部署环境沿用同源 `/uploads` 代理。见 [RENDER-029](tasks/RENDER-029-preview-image-download.md)。

### 软装后台任务

单图软装、装修底图＋已选商品的概念及正式入口均支持点击后立即站内返回、切换页面或楼层。画布保存与装修底图导出由应用继续执行；服务端收到完整请求并建任务后，可刷新、关页或退出浏览器。上传前直接关闭浏览器、刷新或切换账号不保证提交。仍需可用的 WebGL、网络及有效权限。

原 `POST` 另可传 `expectedDecorationRegions`（按当前顺序排列的启用且可见的布置区 `polygonMm`，无则 `[]`）。传入后同时比较目标空间快照和避让区，允许其他房间单独修改；未传沿用严格画布修订比较。正式任务始终要求楼层确认 ID 有效。受理时返回 `previewId` 和 `SUBMITTING`；排队被拒则可直接返回失败。新增可选 `generationStage`：`QUEUED`、`PREPARING`、`GENERATING`、`SAVING`。`generationTiming` 的 `guideMs` 从服务端解码至受理，`queueWaitMs` 为等待时间，`collectionMs`、`understandingMs` 为商品图片和视觉理解，`drawingMs` 包含场景及制板，`compilationMs` 为提示词编译，单位毫秒。单图不收集商品图片。

仅 `renderProductReferences.decorWorkflow=v1` 的新任务由后端每 5 秒扫描到期记录，每批最多 24 条、并行最多 4 条；详情 GET 不触发供应商请求。等待、准备（15 分钟）、供应商执行分别计时。已获取远程任务 ID 的任务可继续轮询；TTAPI 软装轮询取得 URL 后和 OpenAI 延期下载一样使用私有地址、租约及 5/15/30 秒补下载策略。服务重启不恢复尚未提交的内存队列，到期标记失败；提交结果未知时不重新发起收费请求。详见 [RENDER-039](tasks/RENDER-039-background-decor.md)。

## 接口与状态

楼层路径：`/api/v1/office/projects/{floorId}/render-previews`。

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| `POST` | 楼层路径 | 请求 `clientChangeId`、`zoneId`、`canvasRevision`、`expectedSnapshot`、`style`、`view`、`instructions`。`model` 必填，传模型实例 ID，正式生成另带 `confirmationId` |
| `GET` | 楼层路径 + `/models` | 只返回实例 ID 列表 `models` 与能力目录 `options`；没有后端默认模型，不调用生成服务 |
| `GET` | 楼层路径 + `?zoneId=…` | 最近 30 条当前空间的任务，含不可变快照；不触发收费生成 |
| `GET` | 楼层路径 + `/{previewId}` | 项目成员查询进行中的百炼任务时会读取供应商状态，任务成功后下载并保存 PNG。MiniMax 查询本地后台任务状态。OpenAI 已有结果地址时可触发到期补下载。系统管理员巡查只读取已保存的任务状态、结果和审核记录 |

当前界面提交 `view=AUTO`，无需填写 `style`。45°结构图提供空间和家具的立体参考，平面图提供家具数量、朝向、位置和间距。成图的摄影机位由模型选择。既有客户端仍可提交 `ISOMETRIC` 和非空 `style`。历史 `INTERIOR` 和白模截图任务支持读取。快照字段见前端 `renderPreview.ts` 与后端 `RenderPreviewScene`。
概念预览记录为 `CONCEPT_PREVIEW`，当前空间、排版或商品改变后标为历史。正式效果图记录为 `CONFIRMED_SCHEME`，保存楼层确认 ID，若确认失效即标为历史，晚到的结果仍绑定原输入。两种记录均包含实际模型、任务 ID、来源快照、参数和时间。

百炼创建任务使用 `POST /api/v1/services/aigc/image-generation/generation`，带 `X-DashScope-Async: enable`；查询使用 `GET /api/v1/tasks/{task_id}`。v10 未选品时提交2张无编号布局参考图，已选品时追加1张商品参考板；三图模式单次最多12种商品。`n=1`、`size=1536*1024`，正式默认使用 `prompt_extend=true`、`prompt_extend_mode=direct`；实验回测可显式关闭自动改写。
远程异步任务状态为 `SUBMITTING → PENDING/RUNNING → SUCCEEDED/FAILED`；服务端以工作区事务 advisory lock（按 projectId，与画布保存/选品共用）串行化同一提交，以任务行锁防止同时查询/保存结果。
重复的 `clientChangeId` 和相同内容返回原任务；不同内容不能复用同一 ID。前端在会话存储保留结果不明的请求 ID；相同参数重试复用 ID。明确失败后按当前布局重试会创建新任务。

首个可用模型仅为前端预选。旧会话存在结果未知且缺少模型 ID 的请求时不自动补选或重放；先核对历史和计费，重新选模并确认后才能新建收费任务。OpenAI 网关错误只返回本地分类提示，不回显上游正文；有效请求 ID 可用于平台核对。一次响应含多种图片交付形式时，优先保存首个可校验的内联图片，内联无效才使用同一响应中的合规 HTTPS 地址，不自动重新生图。
连接超时可能已在供应商受理，页面会提示核对百炼记录；没有任务 ID 时无法查询或保证供应商侧去重，不自动重提交。

## 提示词编译与保存

新任务由 `RenderGenerationPolicy` 确定完整技术、精简、固定机位、保留排版、单图软装或装修选品模式。提交给模型的图片、`generationImages` 清单和图号来自同一有序集合。只用于审核的平面图、编号图不参与生图编号；没有商品板的保留排版任务不引用商品板图号。原有 A/B/C/D/E 请求、商品数量限制和幂等规则不变。

`render-prompt-v2` 在入库前按需编译任务、图片职责、不可变约束、空间与布局事实、家具与绑定、编辑优先级、风格、软装、偏好和输出要求。静态模板统一位于 `backend/src/main/resources/prompts/render/`；带键短片段由 `PromptBundle` 从 [render-text.properties](../backend/src/main/resources/prompts/render/render-text.properties) 以 UTF-8 读取，Java 仅填充图号、房间、商品及勾选状态等业务变量。自动构图按实体墙表现；固定白模、保留排版、装修及新发起的旧 `ISOMETRIC` 请求锁定底图机位，保持已有淡化前墙，不凭空剖切。无商品板时不要求应用商品。OpenAI 兼容协议的横向 3:2 要求由编译器追加，最终文本与 MiniMax 一样按 32,000 个 Unicode 码点校验。其他协议保持原生尺寸或画幅参数。DashScope 的 `negative_prompt` 独立编译，禁止额外家具、重影和错误合并，不抑制合法同款。见 [RENDER-034](tasks/RENDER-034-structured-render-prompts.md)。

`office_render_preview.prompt` 保存最终正向文本；新版软装先以空串占位，入队后编译，提交前与最终参考图快照原子写入。`snapshot_json.renderProductReferences.promptMetadata` 私有保存 `mode`、`version` 和可选的 `negativePrompt`。创建、详情与列表响应不公开这些内容或私有 `decorInput`。同步与后台提交都使用已存文本，供应商内部增强结果不在此列。旧任务不补写画幅或负向文本，查询、审核和补下载不重新编译，无需改表或新增配置。详见 [RENDER-030](tasks/RENDER-030-unified-prompt-compiler.md)。

## 存储与失败处理

启动期幂等建立 `office_render_preview` 表，保存效果图快照、参数、模型、任务状态、正式确认 ID 和本地资源地址；不存储 API Key。
布局参考图与效果 PNG 保存到配置目录，保存成功才标记 `SUCCEEDED`。百炼结果只从其 HTTPS OSS 地址下载，且不会向图片地址转发密钥。MiniMax 使用接口内联的 PNG。两条路径均限制文件大小和像素数。
项目成员打开窗口时每 3 秒查询进行中或待核对的任务，关闭后暂停页面查询，重新打开后恢复。新版软装后台继续执行。系统管理员巡查只通过手动刷新读取已有数据。百炼任务及临时图片地址有效期约 24 小时，百炼仍依赖成员查询，运行超过 23 小时的未完成百炼任务将在项目成员下次查询时标为超时，可能需要重新生成。
详情查询接口暂时失败时保留原任务，可点 **重新查询任务**；不自动重新计费。未配置密钥、权限/地域错误、限流、任务失败均明确反馈，无演示结果回退。
项目重置不删除预览历史；被删除空间的任务继续保存在数据库，当前 UI 只提供当前空间记录入口，不提供全项目归档管理。

正式方案的生成条件和验证范围见 [FLOW-007](tasks/FLOW-007-product-scheme.md)。真实供应商图片对应和百炼生成效果需继续验收。

参考：[千问图像生成与编辑 3.0 官方接口](https://help.aliyun.com/zh/model-studio/qwen-image-generation-and-editing-api-reference)。

### OpenAI 结果补下载

以下为原有非托管任务行为；新版软装的 OpenAI、TTAPI 自动补下载见[软装后台任务](#软装后台任务)。

支持延期下载的同步协议（当前仅 OpenAI）成功返回 HTTPS 地址且没有内联 PNG 时，先保存 `provider_request_id`、`provider_image_url` 和供应商完成时间，状态为 `DOWNLOAD_PENDING`。首次立即在原后台线程领取并下载，领取后为 `DOWNLOADING`。`imageUrl` 只返回发布后的本地 PNG；临时签名地址不写入响应或快照。不要开启 `RenderPreviewMapper` 的 SQL 参数调试日志。内联 PNG 直接保存，未启用延期下载的 URL 直接下载，百炼和 TTAPI 仍在轮询成功后下载。

HTTP 408、429、5xx、临时网络或保存失败时，最早在 5、15、30 秒后由成员查询详情触发下一次下载，共最多 4 次。补下载排队最多 30 秒，调度拒绝或排队过期后延迟 5 秒再领取，不计下载次数。执行租约 2 分钟；服务重启后按记录和租约恢复。没有定时扫描，关闭弹窗会暂停后续查询，已领取的下载继续。列表、管理员巡查和重复创建请求不会补下载。链接可能提前失效，建议尽快重新打开弹窗；任务创建满 23 小时后不再启动新下载。

非法地址、链接失效、模型路由不匹配、图片不合规或次数耗尽时，返回 `FAILED` 和只读的 `failureStage: "DOWNLOAD"`。成功或最终失败清空私有结果地址。无需也不能在原任务重新提交生图；核对平台记录后，用户可确认费用风险并创建新任务。升级与回退见 [RENDER-027](tasks/RENDER-027-openai-download-recovery.md)。

## 所选商品外观参考（2026-10-20）

以下按日期记录历史演进。当前参考图数量、角色、墙体表现与提示词策略以上方「使用方式」及「提示词编译与保存」为准；技术版包含空间 JSON，精简版也可包含经验证的间距及偏移毫米值。

已选品模块会按后端可用商品目录读取图片、去重并生成无P文字的商品参考板，与无文字45°结构图一起发送给模型；最多24种商品、总计最多三张输入图。缺图或商品不可用时生成前报错，不退回通用家具。记录包含 productImagesUsed 和 productReferences（商品/规格/照片摘要、家具绑定及 sheetUrls），这些参考数据保留在后台，页面可展开核对实际使用的参考板。旧图没有自动补用照片，需要重新生成；尚未选品仍可生成概念预览。文件从本系统 uploads/images 读取，独立外链应先入库，格式不可解码时补充 PNG/JPG。详见 [RENDER-003](tasks/RENDER-003-selected-product-image-references.md)。

## 多角度商品参考与完整场景（2026-10-20）

新版从商品图库选择主图及当前变体/公共辅助图，去除重复内容，单款最多 4 个可用视角；每款合为同一 P 编号，照片数不表示家具数量。任务返回 usedImageCount/images，界面显示款数及使用图片张数。生成输入的第一张图改为无文字立体空间引导，原平面图作为生成依据核对附件，页面可展开查看；正向与 negative_prompt 均禁止中央图板、平面叠图、文字清单和分栏拼贴。实际引导图以 layoutGuideUrl 保留，旧任务不会更新成新输入。规则和验证见 [RENDER-004](tasks/RENDER-004-multiview-products-and-scene-guide.md)。

## 实际空间约束（2026-10-20）

新任务自动从当前毫米设计测量房间比例/净面积、主模块行列、真实离墙和组间净距、方向/镜像与禁放区域，完整数值保存在layoutContext；生图提示词只要求保持图1中的比例、离墙关系、组间距离和通道，不发送具体毫米数值。原户型按来源修订和稳定空间ID核对，整张底图不送入生成；未知门窗不作为事实。L型占地与镜像进入无文字立体引导，页面可展开layoutContext核对。重启新版后端并新建任务生效，历史任务不回填。详见 [RENDER-005](tasks/RENDER-005-physical-layout-context.md)。

## 家具与商品绑定、生成后核对（2026-11-20）

新任务从后端已校验scene自动分配F家具编号和P商品编号：一件家具一个F，同款商品共用P。当前45°结构图、平面控制图和商品参考板均绘制对应编号，提示词使用同一F/P映射；成品不得保留编号。早期无编号实验仅适用于历史任务，历史数据不回填。

PNG 保存后，系统使用现有 Qwen-VL 配置核对家具数量、相对布局、建筑和商品外观。自动构图采用画面核对，家具的实际位置和间距仍需对照平面图。固定机位任务另按 45° 参考投影计算中心偏移和地面轮廓 IoU。`SUCCEEDED` 表示已生成并保存图片。详见 [RENDER-011](tasks/RENDER-011-spatial-layout-control.md)。
## 生图前商品视觉理解智能体（2026-11-23，实验）

设置 `RSDP_RENDER_PRODUCT_AGENT_ENABLED=true` 后，已选商品会先经现有 Qwen-VL 视觉配置生成商品档案，再由程序保守选图并编译提示词；`RSDP_RENDER_PRODUCT_AGENT_MAX_NEW=4` 限制单次首次理解款数。档案按图片内容哈希、模型和协议版本缓存，页面可核对智能体/降级状态及实际选图。设置为 `false` 可回到静态 v6 提示词和候选图行为；任务版本仍标记 v7 以区分代码链路。

商品理解使用 `DASHSCOPE_API_KEY`、`DASHSCOPE_BASE_URL` 和 `RSDP_VISION_MODEL`，不重复调用生图模型。真实 A/B 时两边的生图模型和参数必须相同。新任务会从可靠贴墙的人工门窗标注生成结构洞口并记录未解析标注；高度仍是示意，不能当成实测。详见 [RENDER-010](tasks/RENDER-010-product-visual-agent.md)。

新版效果图任务使用无F编号的45°结构图、无编号平面图和带P编号的商品参考板，带F结构图仅供审核和人工追溯。45°参考图保留房间周边的完整墙面，近侧墙以半透明方式显示，门窗洞口贴合已保存的标注。商品理解 v2 会先报告单品/套组/多商品并识别目标主体；套组只有在目标区域可靠、可裁剪时才进入生图，否则报错要求核对或补充单品图。目标框裁剪不是像素级分割，页面会保留人工复核提示。旧任务和历史商品档案保持原样，需重启后端并新建任务使用新协议。

## 三图空间控制与几何审核（2026-11-24，实验）

`spatial-control-v1` 保存世界毫米地面轮廓及立体和平面参考各自的 `0～1000` 地面中心和多边形。`RenderLayoutSemantics` 仅在有证据时描述直线、顺序、间距、旋转和端部居中。偏心端椅与错位排保持原偏移，归属存疑或未被结构覆盖的座椅逐件回退，不按最近主体强行分配。

几何审核阈值可通过 `RSDP_RENDER_GEOMETRY_AUDIT_CENTER_PASS_RATIO`、`CENTER_FAIL_RATIO`、`IOU_PASS`、`IOU_FAIL`、`MIN_CONFIDENCE` 和 `ROOM_IOU_PASS` 配置，完整变量名见 `.env.example`。v10 的观测提示词不提供预期数量或目标坐标，避免审核模型照抄答案；类别仅作为轻量匹配因素。默认值仅为实验起点，必须用真实样本校准。数值坐标和审核不能等价于 ControlNet、蒙版或三维几何硬约束。详见 [RENDER-011](tasks/RENDER-011-spatial-layout-control.md)。

## 提示词 A/B/C/D/E 实验与生成计时（2026-11-24）

Agent 前端使用 `renderExperiment=1` 查询参数显示实验面板。A 为当前完整提示词，B 为精简提示词，C 精简且生图不传平面图，D 在 B 上开启 `prompt_extend=direct`，E 在 A 上开启同一 Direct 改写。样本 seed 为 `1100+序号`；每次点击只提交一张。实验模式和实际输入图片哈希保存在任务快照，不同实验参数不能复用幂等请求。普通入口默认使用正式 E，实验面板可显式回测 A/B/C/D。任务响应增加 `generationTiming`，页面显示实时等待、最终总耗时及准备/提交、服务生成、图片下载阶段；Direct 改写包含在服务生成耗时内，当前无法单独拆分。详见 [RENDER-012](tasks/RENDER-012-prompt-ab-experiment.md)。
