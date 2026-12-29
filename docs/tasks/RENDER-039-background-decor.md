# RENDER-039 软装预览即时反馈与后台持续生成

2026-12-29，已实现并本地验证，待真实供应商和业务验收。接续 [RENDER-026](RENDER-026-shared-render-scheduler.md)、[RENDER-027](RENDER-027-openai-download-recovery.md) 和 [RENDER-030](RENDER-030-unified-prompt-compiler.md)。

## 目标与交接点

单图软装及装修选品在概念、正式入口均应立即显示“生成中，请稍后”。用户可直接站内离开；后端建任务后关页无需返回也应完成生成和保存。相同提交最多调用一次生图，设计失效不能继续收费，已提交任务的迟到结果保留为历史。

原来 `RenderPreview.vue` 的 `stillCurrent()` 在组件卸载后阻断后续提交，且后端把收图、视觉理解、制板和编译放在任务插入之前。现在由 [Pinia 提交模块](../../frontend/app/stores/decorRender.ts) 按用户、楼层、空间和用途保留在途状态。点击冻结参数，先绘制等待界面，再并行保存画布和离屏导出。会话变化禁止旧请求借用新账号；生成请求使用原楼层和预期用户。重进时合并提交回执和列表，响应丢失时用原 `clientChangeId` 与原图重试。**完整输入上传并建任务前直接刷新或关闭浏览器仍可能中断**，主线程 WebGL 导出本身不是后台服务。

## 后端与计费边界

- [RenderPreviewService](../../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/RenderPreviewService.java) 校验目标快照、机位与正式确认，保存底图、摘要和私有准备参数。返回新任务时不等待商品图库和提示词。前端传入有效布置区毫米多边形；只改变其他空间时不以楼层修订变化单独否决，正式确认仍须有效。未传布置区的旧客户端沿用修订检查。
- 共享调度器按任务行锁领取；恢复并核对原账号和楼层编辑权限。不同规格的图片收集共用 4 个工作线程，按原顺序合并。复用视觉缓存、图像清单、统一编译器和审核定位；单图跳过商品板及理解。收费前正式方案核验全案目录，概念装修选品重新核验当前规格，公共规格跳过短时有效性缓存。再次检查权限、设计、避让区、确认及准备时限，条件写入最终输入成功才调用模型。
- [后台检查器](../../backend/src/main/java/com/rsdp/officeproduct/importer/office/service/DecorRenderMonitor.java) 只检查新版软装任务。远程查询按领取时间防旧响应覆盖，TTAPI 结果地址和 OpenAI 延期下载复用私有存储及限次补下载，读历史不会重新发起生图。无需新增表或配置。进程重启不重放内存中的生成请求；已提交且有远程任务 ID 或待下载地址的记录继续检查。详见[接口与时间字段](../render-configuration.md#软装后台任务)。

## 验证

- JDK 21，`mvn -f backend/pom.xml test`：1299 项，144 跳过，0 失败、0 错误。模拟存储、模型和时钟条件覆盖重复领取、权限变化、避让区变化、准备超时、商品失效、异步轮询故障恢复、无人打开页面时保存、补下载不再提交及旧记录。保留原有提示词摘要、图号、机位和定位断言。中途发现 JSON 显式 `null` 避让区兼容问题，已修复。
- 临时 `postgres:16-alpine` 容器、随机隔离 schema，`mvn -f backend/pom.xml -Dtest=RenderPreviewPostgresTest surefire:test` 单独通过（1 项，无跳过）。核验到期筛选、准备结果条件写入和回读、行锁及旧记录。已停止并自动移除容器，不连接项目库。
- `frontend/` 下 `pnpm build`、`pnpm e2e:render-preview`、`pnpm e2e:scheme-render-entries` 通过。Chrome + 模拟 API，覆盖保存阻塞 10 秒、返回白模再进入、切换楼层状态后仍向原楼层发送正式快照、丢失软装响应后复用原 ID、分阶段提示、WebGL 参考图及只读权限。等待提示多轮观测为 38–464 ms（自动化发起点击至可见，含等待按钮可操作时间，非首帧计量或延迟承诺）。
- 性能对照：4 款商品各模拟 150 ms 冷读，视觉理解关闭，末轮串行准备 824 ms、并行 350 ms，商品清单和商品板字节一致。只比较本地商品准备阶段，不代表线上供应商总耗时。
- 独立生产预览执行 `node scripts/e2e-workflows.mjs` 通过；`MOCK_API=1` 下 `node scripts/e2e-smoke.mjs` 在第 103 行既有空间编辑文案断言失败：预期“点击选择空间…滚轮”，页面为“拖动房间可移动…”。不修改无关交互和断言。
- 未部署、未重启用户服务，未做真实账号端到端联调、收费模型调用、生产并发压测或成图质量验收。
