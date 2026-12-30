# RENDER-040 家具定位 Vision 模型接入

2026-12-30，已实现并完成本地模拟验证，待真实模型和样本验收。接续 [RENDER-037](RENDER-037-gemini-product-location.md)。

## 范围

- [独立配置](../render-configuration.md#家具定位-vision-模型)按协议注册模型，以实例 ID 选择。显式选择时只用本实例，配置错误不回退；留空时按原生图实例匹配 OpenAI 网关，保留旧 TTAPI 路由和整组凭据选择。
- [接入层](../architecture.md)使用 `VisionRequest` 和 `VisionResult` 处理有序多图、请求参数、JSON 对象及脱敏诊断。家具定位自行校验两张输入图和 `items`，同批次整图及最多两次局部补查复用同一实例。手动重新定位使用当前配置，不自动补算或重发。
- 只迁移装修选品成图的商品定位。生图模型目录、质量审核、图纸识别、接口、前端和数据库不变。保留 `product-hotspots-v2` 及旧结果保护。

## 验证

- JDK 21：协议、注册与路由、定位、商品审核、预览、生图模型目录和 Qwen 专项共 213 项通过。模拟 HTTP 覆盖单图通用 JSON、双图顺序、网关隔离与切换、旧连接、输出截断、错误分类、补查和失败保留。
- `mvn -f backend/pom.xml test` 共 1336 项，1184 通过，152 跳过，0 失败、0 错误。`compose.yaml` 与 `compose.deploy.yaml` 均用测试值验证解析及五项定位环境变量传递，未启动服务。
- 未执行前端构建或 UI 回归，未上传真实图片、未发起付费调用。下一步按 [RENDER-036](RENDER-036-product-location.md) 使用获准样本核对实例、模型、Token 消耗和人工标注框，验证网关对推理参数的支持。
