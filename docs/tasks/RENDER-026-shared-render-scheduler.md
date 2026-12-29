# RENDER-026 后台生图共享调度器

2026-12-26，代码与本地模拟验证完成，待真实环境验证。接续 [RENDER-025](RENDER-025-image-protocols.md)，依赖既有任务行锁、参考图文件与生成快照。

输入为已预约的 OpenAI、MiniMax 任务和模型额度；输出为有界调度后的原有任务状态和结果。验证全局及模型上限、等待与执行租约隔离、异常释放、参考图一致性、幂等和关闭。远程提交与历史查询保持兼容。

## 实现与边界

- 模型保留独立连接，移除实例线程池与 `execute`。单 JVM 内使用一个共享工作池、一个有界等待队列及定时过期检查器。默认全局 6、单模型 2、等待 10、超时 900 秒，详见[配置](../render-configuration.md#后台生图调度)。
- 先分配额度再提交工作线程，按顺序绕过额度耗尽的模型，释放或提交失败均回收额度。同步停机先停止调度，再销毁模型和存储资源。
- 沿用 `clientChangeId` 和任务行锁。等待回调与执行领取只能处理尚未领取的 `SUBMITTING` 记录；领取后从快照重读有序参考图并核验 SHA-256，不持有图片数组排队。原记录没有等待字段时使用原租约逻辑。
- 不改变前端 API、表结构或远程异步协议；不实现跨 JVM、账号级限流、自动重试或队列恢复。

## 验证记录

- JDK 21：`mvn -f backend/pom.xml "-Dtest=RenderTaskSchedulerTest,RenderPreviewServiceTest,RenderImageModelRegistryTest,OpenAiImageModelTest,MiniMaxImageModelTest,TtapiImageModelTest" test` 66 项通过，无跳过。使用阻塞任务和模拟时钟，10 个模型 ID 的执行峰值为 6，第 17 个任务被拒绝；覆盖模型上限、绕过受阻队首、零队列、过期、异常与中断释放、关闭拒绝。服务测试使用模拟存储及供应商，覆盖领取幂等、超时、楼层任务移除、参考图缺失及摘要变化、旧任务与远程协议。
- `mvn -f backend/pom.xml test` 构建成功，Surefire 合计 1145 项，1001 通过，144 跳过，0 失败、0 错误。
- `docker compose --env-file .env.example -f backend/docker-compose.yml config -q`、`docker compose --env-file deploy/.env.example -f compose.deploy.yaml config -q` 通过，部署配置仅在命令进程内提供数据库密码、鉴权密钥和百炼密钥占位值。未启动容器。新增文档链接、`git diff --check` 通过。
- 未运行前端构建或 UI 测试；未做真实收费生图、真实账号业务验收、生产并发压测或部署停机演练。上线前应按供应商额度核实模型配置并验证停机时任务状态。
