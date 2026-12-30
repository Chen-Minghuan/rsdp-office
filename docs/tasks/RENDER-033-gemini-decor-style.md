# RENDER-033 Gemini 装修选品固定风格

2026-12-27，基线 `dedc64f4`。接续 [RENDER-032](RENDER-032-gemini-soft-decor.md)，对应[效果图需求](../product-requirements.md#7-家具推荐方案确认与效果图)和[生图配置](../render-configuration.md)。

## 目标与实现

- 仅 `gemini-nano-banana-3` 的「装修底图＋已选商品」使用固定风格。复用按实际模型名确定的四图策略，`RenderGenerationPolicy` 将已校验的 `decoration` 完整传入 `RenderPromptContext`，不依赖软装是否勾选。新任务版本为 `decor-orientation-v3-style`，不改请求哈希、历史记录、公开 API、弹窗或 Three.js 底图。
- `RenderVisualTaskPrompt` 在原有装修材质说明后，按 `decoration.theme` 选择[浅灰商务](../../backend/src/main/resources/prompts/render/decor-style-slate.md)或[暖木自然](../../backend/src/main/resources/prompts/render/decor-style-oak.md)，填入场景快照的 `zone.name`，追加一次[共同约束](../../backend/src/main/resources/prompts/render/decor-style-constraints.md)。其后按勾选追加软装要求，再保留用户补充偏好和最终输出要求。
- 风格只约束环境与允许的软装；商品颜色、材质和结构以参考板为准，家具位置、朝向和机位遵循原参考图。与固定风格冲突的偏好保留原文，但明确要求模型不采纳。

## 验收方法

模拟提交覆盖两种风格各八种软装组合，核对风格互斥、空间名称、段落顺序、冲突偏好、四图及商品绑定、保存与提交文本一致性。编译测试核对最终长度上限及其他模式隔离。

真实成图需另行授权计费：固定房间、机位、选品和软装，每种风格各生成三次。检查浅灰商务的灰色方块地毯、灰白墙、中性柔光与暖木自然的浅橡木地板、米白墙、微暖柔光是否稳定可辨，同时核对商品原色、结构、布局和机位。模拟测试不代替视觉验收。

## 验证记录

- JDK 21：`mvn -f backend/pom.xml "-Dtest=Render*Test,OpenAiImage*Test,DashScopeImageModelTest,MiniMaxImageModelTest,TtapiImage*Test" test` 共 208 项，207 通过、1 跳过。16 种组合模拟提交均通过，单图、常规模式和 MiniMax 三图未注入新段落。
- `mvn -f backend/pom.xml test` 共 1202 项，1058 通过、144 跳过，0 失败、0 错误。未运行前端构建或 UI，未做真实数据库联调、供应商计费生图或业务验收。
