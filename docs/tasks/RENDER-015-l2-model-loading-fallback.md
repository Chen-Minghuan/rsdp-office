# RENDER-015 L2 模型加载与白模失败恢复

日期：2026-11-26
状态：已实现；专项验证和本地真实页面复核通过

## 任务目标

修复商品模型加载失败后白模接近空白的问题，并保证：

1. 模型 URL 指向实际后端资源，而不是落到前端页面。
2. 模型请求携带登录凭据。
3. 下载或解析失败时恢复基础白模，不让家具消失。
4. 失败资源可以从注册表和请求队列中释放，允许重试或重新生成。
5. 后端只有在实际 GLB 文件存在时才复用“已生成”状态。

## 原因与修复思路

### 1. 模型地址错误

原模型 URL 为 `/api/v1/office/l2-assets/{productId}/file/model`，直接交给 `GLTFLoader` 后会从当前前端地址请求。实测 `localhost:3001` 返回 Nuxt HTML，导致 GLB 解析失败。

修复时复用项目现有 `sameOriginAssetUrl`，不新增地址拼接规则；缓存也统一使用解析后的 URL，避免同一资源以不同地址重复缓存。

同时在共享 `GLTFLoader` 上启用 `withCredentials`，让跨端口请求能够携带会话。

### 2. 失败时基础白模没有恢复

原逻辑对绑定商品的家具先隐藏基础白模，等待 L2 替换；加载失败只写错误信息，没有恢复基础白模。

现在失败分支会：

- 忽略已经过期场景的异步错误。
- 将对应家具的基础白模恢复为可见，并把模型等级记为 L0。
- 保留明确错误提示，说明已恢复基础白模。
- 注销该商品的失败模型，清理请求去重标记和旧计时，使后续场景刷新可以重新尝试。
- 不改变家具位置、尺寸、旋转、商品绑定或二维排版数据。

### 3. 元数据存在但 GLB 文件丢失

原后端 `hasAsset` 只检查 `asset.json` 元数据。现在改为调用现有 `assetFile(productId, "model")`，必须找到实际 `.glb` 文件才允许复用成功状态。

因此后端重启导致临时文件丢失后，再次入队会重新生成，而不是持续返回一个没有文件的成功记录。

## 文件与具体修改

| 文件 | 修改内容与职责 |
| --- | --- |
| `frontend/app/utils/furniture3d/modelLoader.ts` | 使用现有 `sameOriginAssetUrl` 解析模型地址；启用加载凭据；按解析后 URL 缓存，失败仍删除缓存。 |
| `frontend/app/utils/furniture3d/modelRegistry.ts` | 新增 `removeProductModel`，只负责注销指定商品的失败资源，不影响其他商品或类别模型。 |
| `frontend/app/components/OfficeCanvas/WhiteModelPreview.vue` | 加载失败时恢复基础白模、更新 L0 状态、注销失败资源并允许重试；增加测试用可见性探针，销毁时同步清理。 |
| `backend/src/main/java/com/rsdp/officeproduct/importer/office/service/L2AssetJobService.java` | `hasAsset` 从“只读元数据”改为“核验实际 GLB 文件”。没有修改生成器、数据库结构或文件存储方式。 |
| `frontend/scripts/test-furniture3d.mjs` | 验证注销商品模型后回退到类别模型。 |
| `frontend/scripts/e2e-white-model.mjs` | 验证模型请求走后端；模拟一个正常 GLB 和一个 HTML 错误响应，验证失败商品恢复可见且不影响已成功的 L2。 |
| `backend/src/test/java/com/rsdp/officeproduct/importer/office/service/L2AssetJobServiceTest.java` | 新增临时文件测试：只有元数据时不复用，实际 GLB 写入后才复用。 |
| `docs/status.md` | 记录本次修复、验证和剩余边界。 |
| `docs/tasks/RENDER-015-l2-model-loading-fallback.md` | 本修改说明。 |

本次没有修改 L2 模型生成器、商品资料、二维几何、推荐规则或数据库迁移，也没有回退工作区中已有的其他 L2 改动。

## 实际验证

| 检查 | 实际结果 |
| --- | --- |
| 前端 `pnpm build` | 通过。 |
| `node frontend/scripts/test-furniture3d.mjs` | 通过；包含失败模型注销与回退。 |
| `pnpm e2e:white-model` | 通过；本机 Microsoft Edge，全部 API 模拟。覆盖正常模型加载、错误响应后的基础白模恢复，以及既有点选、绑定、旋转、拖动、AI 入口和装修视角。 |
| `mvn -f backend/pom.xml -Dtest=L2AssetJobServiceTest test` | 5 项运行，0 失败，0 错误，0 跳过。 |
| `git diff --check` | 通过。 |

## 本地真实页面复核（2026-11-26）

- 后端通过原启动方式 `mvn spring-boot:run` 完成重启，`/actuator/health` 返回 `UP`。
- 项目成员在独立 Microsoft Edge 会话中手动登录；实际进入 `DEV-OFFICE-FLOOR-1` 的 `FPR-8B5C97D0` 空间并打开 3D 预览。
- 三个商品模型文件请求均为 HTTP 200，`Content-Type: model/gltf-binary`，不再返回前端 HTML。
- 初始 8 件家具为 L0；模型生成和加载完成后最终为 `L0=0 / L1=0 / L2=8`。
- 页面没有模型失败提示，`pageErrors=[]`、`consoleErrors=[]`。
- 已查看[真实复核截图](../../output/temp/RENDER-015-real-review.png)，墙体、地板和 8 件家具均可见；页面显示“L2 自动示意 · 待复核”。
- 复核过程没有拖动、旋转、替换或保存真实排版，只读取空间并触发现有模型生成/加载链路。

## 未覆盖与使用注意

- 模拟 UI 专项和真实页面复核分别记录；未执行完整 Java 全量测试或全部前端 UI 脚本。
- 当前结果证明模型下载、解析、替换和页面显示链路通过；自动生成模型的外观准确性仍按页面“待复核”处理，不等同于视觉质量验收。
- 后端已完成本机重启并生效；其他环境仍需部署/重启对应进程。
- L2 仍沿用现有临时目录设计，本次没有新增持久化资产库。
