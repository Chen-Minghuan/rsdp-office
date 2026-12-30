# RENDER-030 统一效果图提示词编译与提交链路

2026-12-27，基线 `8ee50993`，工作区未提交。接续 [RENDER-028](RENDER-028-generation-policy.md)，对应[需求第 7 节](../product-requirements.md#7-家具推荐方案确认与效果图)和[提示词保存契约](../render-configuration.md#提示词编译与保存)。

## 目标与实现

- 六种内部模式由 `RenderGenerationPolicy` 解析；A/E 对应 `TECHNICAL`，B/C/D 对应 `CONCISE`，固定机位精简对应 `FIXED_SCENE`；另有 `PRESERVE_LAYOUT`、`DECOR_SINGLE`、`DECOR_PRODUCTS`。保留实验参数、能力校验、请求哈希和执行策略。
- `RenderGenerationImages` 记录每张图的角色、位置、地址、内容哈希和字节；`RenderImagePrompt` 按实际角色校验及编号。商品板索引与板内组序号分开，不根据有无平面图推算图号。多板和调序属于编译器回归用例，不放宽生产选品上限。
- [编译器](../../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/RenderPromptCompiler.java) 是唯一生图文本入口。`RenderProductAppearancePrompt` 复用商品视觉档案，缺失时不生成空段落。保留排版没有商品板时不再要求套用图3；用户输入不做图号替换。单图软装仍不查商品、不生成平面图。
- 正向文本用原 `prompt` 列，负向文本、模式、编译版本用私有快照。`PromptProtocol` 仅在内部设置中传递，不进入模型目录。协议客户端原样序列化文本，历史记录不回填。未改数据库表、前端接口、队列、审核或下载流程。

## 验证记录

- JDK 21。重构前 `mvn -f backend/pom.xml "-Dtest=RenderPreviewServiceTest" test`，61 项通过。保留完整技术（固定与自动视角）、固定机位精简、C 无平面图、单图软装的全文摘要对照（统一换行）。对修正的保留排版图号、商品空档案及 OpenAI 画幅单独断言。
- `mvn -f backend/pom.xml "-Dtest=Render*Test,OpenAiImage*Test,DashScopeImageModelTest,MiniMaxImageModelTest,TtapiImage*Test" test`：首轮 179 项，增加模拟 HTTP 与后台读取验证后 181 项，180 通过、1 跳过、0 失败、0 错误。模拟 Mapper 保存、真实 DashScope 序列化与模拟 HTTP 接收逐字比较正负向文本，逐张核对哈希；另测四种协议序列化、角色缺失、板序变化、最终长度、幂等、私有字段及历史任务。
- 最终核查去除技术模式对“后续商品参考板”的位置假设，未选品时省略该句。技术模式对照测试只在校验旧摘要时还原这一处差异。无有效照片计数的商品组拒绝编译。修改后复跑专项结果不变；`mvn -f backend/pom.xml test` 两次均为 1175 项，1031 通过、144 跳过、0 失败、0 错误。
- 静态检查：生产代码只有服务中的一个编译调用点，生图客户端无模板读取及提示词拼接，生成片段无固定数字图号。新增文档链接、工作区差异和新增文件尾空白检查通过。
- 未配置 `RSDP_TEST_POSTGRES_URL`，隔离库读写测试跳过；模拟 Mapper 不是实际 PostgreSQL 验证。未运行前端构建、UI、真实供应商调用、收费生图、部署或业务验收。下一步可在隔离测试库核对文本回读，在授权环境比对真实提交和成图。
