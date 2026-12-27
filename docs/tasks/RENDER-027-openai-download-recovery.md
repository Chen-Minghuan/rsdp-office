# RENDER-027 OpenAI 结果补下载

2026-12-27，已实现并完成本地模拟验证，待数据库及真实环境验证。依赖 [RENDER-026](RENDER-026-shared-render-scheduler.md) 的共享调度器、预览任务行锁及历史模型路由。

输入为 OpenAI 已返回的 HTTPS 结果与原生成快照。目标是在供应商结果提交入库后只重试下载、校验和保存；输出为本地 PNG 或明确的下载失败提示。内联 PNG 和异步供应商不改变任务流程。

验收：模拟限流、服务恢复、重复请求、并发查询、租约过期、任务删除和下载耗尽；原任务只提交生图一次，过期执行者不能发布，接口不返回签名 URL。检查数据库迁移、Java 测试、前端构建和模拟 UI 回归。真实收费生图另行授权。

## 实现及升级

- `RenderPreviewDownloads` 将结果落库和首次下载隔开。详情查询到期时复用共享调度器；不新增扫描器、手动补下载接口或自动重新生图。状态、时限及提示见[下载恢复规则](../render-configuration.md#openai-结果补下载)。
- `office_render_preview` 增加 `provider_image_url`、`download_attempts`、`next_download_at`、`download_lease_until`、`download_token`。地址和令牌仅后端使用，禁止输出到日志。未再查询的待下载记录不会自动清除过期链接。限制数据库访问，备份同样按敏感数据处理。
- 停止旧后端后部署新后端；`SchemaInitializer` 自动执行[幂等迁移](../../backend/src/main/resources/db/migrations/20261227_render_preview_download.sql)，再同步升级前端。旧任务默认尝试次数为 0，不改变其状态，已丢失的 URL 无法补回。供应商成功但首次持久化失败仍按提交结果未知处理，需核对平台，不自动重发。
- 回退前先让待下载任务完成或核对平台记录，前后端一起回退并保留新增列。旧代码不识别两个下载状态，回退期间无法补下载，不能将这些任务重置为 `SUBMITTING`。

## 验证记录

- JDK 21：`mvn -f backend/pom.xml "-Dtest=RenderPreviewServiceTest,RenderPreviewFilesTest,OpenAiImageModelTest,RenderImageModelResolverTest,RenderTaskSchedulerTest,RenderPreviewPostgresTest" test`，69 项，68 通过，1 跳过。模拟 429 后重建服务、原 ID 重放、重复领取、并发查询、调度拒绝、租约过期、任务删除、路由变化、存储失败及签名地址脱敏。恢复成功场景断言一次提交、两次下载、零次供应商轮询。重试耗尽场景断言一次提交、四次下载。
- `mvn -f backend/pom.xml test`：1155 项，0 失败、0 错误、144 跳过。未配置 `RSDP_TEST_POSTGRES_URL`，隔离 PostgreSQL 迁移重放、行锁争用及持久化测试未运行；模拟服务重建不代表真实进程重启验收。
- `frontend/` 执行 `pnpm build` 成功（已有重复导入等警告）；`pnpm e2e:render-preview` 通过，使用模拟接口验证等待、下载、成功、禁止重复提交及取消重新计费确认。
- 新增相对链接与 `git diff --check` 通过。未做真实供应商/CDN 联调、收费生图、部署或业务验收。
