# RENDER-019 TTAPI Nano Banana 3 效果图

2026-12-16 已接入并完成合成会议室联调。真实项目的建筑、布局和商品还原待业务核对。

- Java 后端从 `RSDP_RENDER_TTAPI_API_KEY` 读取专用密钥，配置后在概念预览和正式效果图中提供 `gemini-nano-banana-3`。本机私有配置将它设为默认模型。
- 普通生成复用固定机位白模、实例平面图和现有可用商品参考板。按既有房间快照校验排版，提交一张 3:2、1K 效果图。白模截图不可用时沿用后端结构参考。
- TTAPI 异步任务 ID 和提交请求 ID 跟随预览保存。轮询按已保存模型调用相应供应商。下载限于 TTAPI 官方结果域名，经现有图片校验后保存为 PNG。下载失败时可以再次查询同一已提交任务。
- 环境变量、接口和操作入口见[生图配置](../render-configuration.md)。供应商参数见 [TTAPI Nano Banana 3](https://ttapi.io/models/gemini-nano-banana-3)。

## 验证

- `mvn -f backend/pom.xml test` 共 959 项，835 项通过，124 项按环境跳过。新增回归覆盖 TTAPI 模型选择、排队、下载失败后重查和请求幂等。`pnpm build` 通过。
- `pnpm e2e:render-preview` 和 `pnpm e2e:scheme-render-entries` 通过，使用模拟 API。效果图专项覆盖下拉选择、白模截图和任务结果。`pnpm e2e:workflows` 停在仍期待「空间设计／产品选型」的导航断言，`MOCK_API=1 pnpm e2e:smoke` 停在「选择 / 缩放」旧控件。
- TTAPI 直连使用合成平面图完成生成，返回 2 quota。Office 在隔离 PostgreSQL 中使用合成会议室完成提交、同请求重放、轮询、历史回读和下载，成图为 1248 × 832 PNG。样图保留一桌四椅，近侧半透明墙在成图中呈玻璃效果。真实商品参考图和正式方案待实测。
- 本机工作台 3001 和新版 Java 后端 8082 健康检查通过。真实账号的浏览器生图未验收，本机引导账号的登录检查返回 401。未发布到远程环境。
