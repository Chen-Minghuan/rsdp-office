# RENDER-032 Gemini 装修选品软装动态提示词

2026-12-27，已实现并完成本地模拟验证，待真实成图验收。基线 `1744dfc1`，工作区未提交。接续 [RENDER-030](RENDER-030-unified-prompt-compiler.md) 和 [RENDER-031](RENDER-031-decor-orientation.md)，对应[效果图需求](../product-requirements.md#7-家具推荐方案确认与效果图)。

## 目标与验收

仅 `gemini-nano-banana-3` 的「装修底图＋已选商品」按已有 `decoration` 勾选项追加绿植、墙饰、线性灯引导和一次共用约束。全不选时原文与版本不变。保持四图、家具朝向、商品绑定及用户偏好，不改弹窗、底图或历史记录。

通过 Java 模拟提交覆盖八种组合、版本、保存与提交文本一致性及其他模式隔离。真实视觉验收另行授权：同一房间、机位、风格和选品对比全不选、三项分别单选、全选五组，核对软装表现及原有布局与商品还原。

## 实现与验证

- `RenderGenerationPolicy` 复用按实际模型名确定的装修选品四图策略，仅在勾选至少一项时把 `Decoration` 传给提示词上下文，版本为 `decor-orientation-v2-soft-decor`。全不选沿用 `decor-orientation-v1`。不改变请求哈希或接口。
- `RenderVisualTaskPrompt` 通过 `PromptResources` 加载[绿植](../../backend/src/main/resources/prompts/render/decor-plant.md)、[墙饰](../../backend/src/main/resources/prompts/render/decor-wall-accent.md)、[线性灯](../../backend/src/main/resources/prompts/render/decor-linear-lights.md)和[共用约束](../../backend/src/main/resources/prompts/render/decor-soft-constraints.md)，在装修材质说明后、用户偏好前插入。优先强化已有软装，空间允许时少量补充。
- JDK 21：`mvn -f backend/pom.xml "-Dtest=Render*Test,OpenAiImage*Test,DashScopeImageModelTest,MiniMaxImageModelTest,TtapiImage*Test" test` 共 199 项，198 通过、1 跳过。模拟后台提交逐项核对八种组合、四图、朝向、商品绑定、共用约束次数、用户偏好和持久化文本；MiniMax 三图无新增段落，单图及常规模式回归通过。
- `mvn -f backend/pom.xml test` 共 1193 项，1049 通过、144 跳过，0 失败、0 错误。未运行前端构建或 UI，未做真实数据库、供应商计费生图或业务验收。
