# PROJECT-006 项目总览固定参考图

状态：已编码待验证（自动化验证完成，真实业务验收未执行）
更新日期：2026-12-15
关联：[PROJECT-004](PROJECT-004-project-members.md)、[PROJECT-005](PROJECT-005-floor-reference-images.md)、[WORKSPACE-005](WORKSPACE-005-project-overview-navigation.md)

## 目标与验收

项目总览不再读取或维护项目级参考图，所有项目直接显示同一份前端固定资源 `frontend/app/assets/project-reference-cover.png`。该图片只作展示，不上传、不写入项目数据，也不进入图纸识别。

- [x] 所有项目总览显示同一固定 PNG，按 865 × 481 原比例完整显示，不再出现“暂无项目参考图”。
- [x] 项目创建、项目设置不再提供项目图片上传，也不再提交或保存项目级 `referenceImages`。
- [x] 前端项目类型、store、API 与 Java 项目 DTO/实体不再包含项目级图片读写；旧 `PATCH /api/v1/office/projects/{projectId}/references` 不再映射。
- [x] 楼层参考图上传、保存、权限、画布展示、原图读取和推荐消费保持可用；自动化证据范围见下文，未代替真实业务验收。
- [x] 保留数据库遗留列及历史文件，不做删列、清空或文件删除。

## 固定资源来源

用户提供图片原样复制为 `frontend/app/assets/project-reference-cover.png`，通过 Nuxt/Vite 静态资源 import 引用，兼容构建哈希和部署 baseURL。

- 格式与尺寸：PNG，865 × 481，RGBA
- 文件大小：498,706 字节
- SHA256：`360d5a6b5d5db5da5fd7427e874a9430ec24bddd278923330f9f3a4331e8a63c`
- 复制后的资源与源图片 SHA256 完全一致；构建产物包含 `_nuxt/project-reference-cover.WcnV_jDL.png`（498.70 kB）。

## 删除与保留边界

删除项目创建/设置图片编辑器、项目级 `referenceImages` 类型与 API、store action、Java 创建/更新/输出逻辑，以及项目级 PATCH 端点。项目总览只使用固定资源，历史项目图片即使仍存在也不驱动页面。

保留共享 `ProjectReferenceImagesEditor`、`ProjectReferenceImage`、`UpdateProjectReferencesRequest`、图片上传接口、参考图校验和序列化工具；这些仍服务楼层参考图。保留楼层 PUT `/api/v1/office/projects/{projectId}/floors/{floorId}/references`、楼层原图 GET、画布工具栏与模块推荐调用链。

不改写历史迁移 `20261029_project_members.sql`，不删除 `office_design_project.reference_images` 遗留 JSONB 列；当前应用不再读写该列。楼层表 `office_design_floor.reference_images` 完全保留。

## 验证记录

2026-12-10 在本机完成以下验证：

- `pnpm --dir frontend build` 通过，耗时 26.3 秒；固定资源成功进入构建产物。既有重复导入、大 chunk 和依赖警告仍存在。
- `pnpm --dir frontend e2e:workflows` 最终版本通过：固定图片可解码，固有尺寸为 865 × 481，构建后的 PNG 地址正确；两个项目使用相同图片地址，旧空状态消失；完整主工作流通过。测试过程中移除了两处当前页面已不存在的独立“项目工作台”标题等待，并为一处导航补充可见性等待。复验时补充历史项目仍返回 `referenceImages` 的夹具，断言旧图片 URL 的请求数为 0。
- `pnpm --dir frontend e2e:project-floors` 通过：创建/设置弹窗无项目图片编辑器，创建 POST 不含 `referenceImages`，设置保存不调用旧项目 PATCH；项目名、成员和楼层场景保持通过。
- `pnpm --dir frontend e2e:floor-references`、`e2e:project-permissions`、`e2e:module-recommendations` 均通过，覆盖楼层图片上传/保存/权限/展示及推荐消费。
- `MOCK_API=1 pnpm --dir frontend e2e:smoke` 通过。
- 使用现有 Node Playwright 依赖和生产构建，在模拟 API 下核验桌面及 390 px 移动视口：固定图片显示正常、无横向溢出，项目设置无项目图片入口，楼层参考图上传入口仍存在。桌面和移动截图已人工查看。
- Java 项目定向测试 52 项通过，0 失败、0 错误、0 跳过；其中控制器 4 项、服务 48 项。覆盖项目响应不含 `referenceImages`、旧项目 PATCH 无映射，以及楼层 PUT 仍调用楼层保存服务。
- `mvn -f backend/pom.xml test` 全量通过：722 项，0 失败、0 错误、75 跳过；结果为 `BUILD SUCCESS`。75 项为 PostgreSQL 环境门控跳过，不计真实数据库验收。
- 全部 `frontend/scripts/e2e-*.mjs` 经 `node --check` 通过；相关文档相对链接和 `git diff --check` 通过。

以上浏览器套件均拦截 API，属于模拟 UI 验证，不是真实后端联调。未执行真实后端/PostgreSQL 集成、人工业务流程验收、独立 lint/typecheck 或统一 CI；本次不涉及 CAD，未运行 CAD 测试。本次复验新增的测试与文档调整尚未提交，未推送或部署。

- 2026-12-12 当前分支审查复验：`pnpm --dir frontend build`、`e2e:workflows`、`e2e:project-floors` 与 `MOCK_API=1 e2e:smoke` 通过；Java 全量 728 项，0 失败、0 错误、77 项 PostgreSQL 环境门控跳过，`BUILD SUCCESS`。功能提交基线为 `main@5bb6bdf5..8464eef6`，本轮审查修复和复验记录尚未提交；真实数据库和人工业务验收仍未执行。

### 复验与过期测试修正

- 当前工作区再次执行 `pnpm --dir frontend build`、`e2e:workflows`、`e2e:project-floors`、`e2e:floor-references`、`e2e:project-permissions`、`e2e:module-recommendations` 和 `MOCK_API=1 pnpm --dir frontend e2e:smoke`，均通过；另补 `e2e:project-refresh`、`e2e:project-status`，均通过。
- 当前 `mvn -f backend/pom.xml test` 复跑为 730 项，0 失败、0 错误、77 跳过，`BUILD SUCCESS`；跳过项仍属 PostgreSQL 环境门控，不计真实数据库验收。
- `e2e:workspace-isolation` 初跑仍停在匿名 `/` 的旧回跳断言。HOME-001 已规定无显式回跳时登录默认进入 `/home`，因此将根路径期望修正为无 `redirect`，保留 `/canvas`、`/products` 的显式回跳断言；同时补齐首页空快照 mock，重新登录后先断言 `/home`，再点击“项目工作台”继续原隔离场景。完整脚本复跑通过，未修改生产登录代码。
- 固定 PNG 实测为 865 × 481、498706 字节，SHA256 与上文一致；构建产物包含 `_nuxt/project-reference-cover.WcnV_jDL.png`。全部 E2E 脚本 `node --check`、相关文档相对文件链接及差异格式检查通过。

## 2026-12-15 后续更新：项目参考图上传

固定 PNG 继续作为无上传图时的默认参考图。新增后端接口 `GET/POST /api/v1/office/projects/{projectId}/reference-image`：上传要求项目 EDIT 权限，仅接受 JPG/PNG 且不超过 10MB，文件保存在 `uploads/project-cover/` 下并以“项目 ID + 格式扩展名”命名（如 `OPRJ-xxx.png` / `.jpg`），同一项目的 PNG/JPG 替换串行执行，更换格式时删除旧文件；旧格式清理失败会撤销新目标并明确报错。读取要求项目 READ 权限并携带当前账号身份头，未找到文件时返回 404，其他读取异常在页面显示失败，不再伪装成无图片。项目总览点击参考图可上传替换，悬停显示上传图标；原浏览器 IndexedDB 存储已移除。

2026-12-15 审查复验：前端生产构建、项目参考图上传/回读/失败模拟 UI、主工作流及模拟冒烟通过；`OfficeProjectCoverServiceTest` 8 项与新增 `OfficeProjectCoverControllerTest` 3 项定向测试通过，覆盖空文件、10MB 上限、格式、权限、404、图片字节、`Cache-Control: no-store`、旧格式清理失败及 30 轮并发 PNG/JPG 替换。Java 全量 937 项，0 失败、0 错误、125 项 PostgreSQL 环境门控跳过，`BUILD SUCCESS`。真实后端文件系统、真实登录账号和人工业务验收未执行。
