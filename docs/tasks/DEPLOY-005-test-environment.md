# DEPLOY-005 Office 测试环境和测试商品源

## 2026-12-08 增加第 2、3 组测试账号

按用户列出的后缀新增两组，加上原组共三组；密码沿用用户指定的现有测试密码，本文不保存明文。

| 分组 | 登录账号 | 工作区 |
| --- | --- | --- |
| 原组 | `dealer`、`lead`、`designer`、`factory` | `DEV-OFFICE-WORKSPACE`，原有账号、项目和授权保留 |
| 第 2 组 | `dealer2`、`lead2`、`designer2`、`factory2` | `TEST-OFFICE-WORKSPACE-2`，主号 `dealer2` |
| 第 3 组 | `dealer3`、`lead3`、`designer3`、`factory3` | `TEST-OFFICE-WORKSPACE-3`，主号 `dealer3` |

- 只操作测试容器 `rsdp-office-test-postgres-1` 的 `office_test`。新增成员沿用原账号的 `role`、`source` 和商品录入权限；`factory2/3` 与原 `factory` 一样是经销商工作区的 `FACTORY_SALES` 成员，不是工厂主号。项目负责人身份在各组后续创建项目时指定，本次没有复制项目或项目成员授权。
- 操作前完成全库备份并验证 gzip 可完整读取：`/opt/rsdp-office-test/backups/accounts-before-groups-2-3-20261208T105935Z.sql.gz`。校验原四个账号的密码与用户要求一致；新增账号分别生成随机盐 PBKDF2-SHA256 哈希。
- 新增 8 个账号、2 个独立工作区及 2 条操作审计，同一事务提交。前两次因审计表字段/类型与预期不符完整回滚，核对线上表结构及原有 5 个账号后完成；未修改管理员密码。提交后对比原有 5 个账号完整行，数据一致；总账号数 13（含管理员）。
- 真实 HTTPS API 验证：8 个账号逐一登录、读取当前身份和项目列表、退出，并确认退出后 `/api/auth/me` 返回 401。两个主号的工作区账号列表各仅包含本组 4 人；新账号项目列表均为空，未继承原组项目。验证会话全部退出。
- 本次是测试数据配置，无应用代码变更、Git 推送、镜像构建或服务重启；测试站运行镜像仍为 `87159d24a0fc`。未执行前端构建、Java/CAD 测试或图纸业务验收。

## 2026-12-08 为第 2、3 组复用「中山目鹿」项目

来源为用户指定的 `OFLR-1594BE10`（项目 `OPRJ-F217F039`，中山目鹿 / 1F，画布修订 141）。原画布含 15 个空间、20 件家具。

| 工作区 | 新项目 | 新楼层 | 新识别记录 |
| --- | --- | --- | --- |
| 第 2 组 | `OPRJ-755A2CEC` | `OFLR-41E12BB6` | `FPA-193712CE` |
| 第 3 组 | `OPRJ-3AF24A3D` | `OFLR-A06A1A46` | `FPA-1E0AFAE4` |

- 每组保留项目名称、需求、1F、15 个空间的毫米几何、比例、原始识别和建筑标注。重新分配项目、楼层、识别、房间、图纸 ID；原图与预览分别复制为独立文件并校验 SHA256，避免新楼层指向原工作区的识别记录。原始图纸自身的家具线稿仍保留。
- 新画布从空间总览打开，只含空间；不复制家具、排版参数、旧空间模板绑定、选品、购物车、A/B 房间方案、方案确认、报价或效果图。空间复核凭据保留原确认人、时间与几何，并附 `reuseProvenance` 记录复制来源；没有冒充新账号进行了人工复核。原图识别仍保持原有真实/估计来源和精度边界。
- 每组 `lead2/3` 任项目负责人，权限 51（查看、编辑、方案导出、成员管理）；`designer2/3`、`factory2/3` 任协作者，权限 19（查看、编辑、方案导出）；`dealer2/3` 沿用工作区主号权限。
- 事务提交前完成测试库备份并完整读取校验：`/opt/rsdp-office-test/backups/project-reuse-before-20261208T112916Z.sql.gz`；复制结果记录在同目录 `project-reuse-result-20261208.json`，新增两条 `TEST_PROJECT_REUSED` 审计。
- 真实 HTTPS API：8 个账号逐一核验项目/负责人、15 个空间、原图及预览 PNG、空家具和空选品，跨组读取画布与识别返回 403，测试会话全部退出。逐字段核对副本与来源的几何、比例、障碍物、设施及原复核证据相等；数据库核验新楼层的购物车、房间方案、方案确认、效果图和项目报价均为 0。
- 真实 Chromium 只读验证两个负责人直达新楼层，底图、空间名和尺寸正常显示，无页面异常或失败的读取 API；业务写请求拦截，未用 mock 数据替代读取。默认 Playwright 浏览器缓存缺失，改用本机 Chrome 后通过；截图在本机 `/tmp/rsdp-project-reuse-group2.png` 和 `group3.png`，不入库。原空间中有两项待复核提示，副本保留该边界，不扩大空间准确性验收。
- 原项目并发变化：提交后的来源指纹检查发现原购物车发生变化；与备份逐行比较，原项目、楼层、成员、119 条画布历史、识别和房间数据均未变化，原购物车 20 行已被移除。Nginx 日志显示北京时间 19:29:22–19:29:33 有 Edge 浏览器会话逐条成功 DELETE 原楼层购物车，复制脚本没有删除/更新原项目数据；没有覆盖该并行操作，原选品仍保存在备份中。
- 本次只配置测试数据并补充记录，未改应用代码、构建、推送或重启服务，未执行 Java/CAD 测试或新的图纸识别。

## 部署结构

| 用途 | 运行实例 | 数据与配置 |
| --- | --- | --- |
| Office 测试 | Jenkins `rsdp-office-test`，`test` 分支的 [Jenkinsfile.test](../../Jenkinsfile.test)，HTTPS `office-test.rooom.vip` | Compose 项目 `rsdp-office-test`，PostgreSQL `office_test`，`/opt/rsdp-office-test/.env`，独立的会话密钥、数据库、上传目录、备份和发布目录 |
| 测试商品管理和 API | [RSDP 商品服务测试 Compose](../../deploy/compose-catalog.test.yaml)，HTTPS `rsdp-test.rooom.vip` | Compose 项目 `rsdp-catalog-test`，PostgreSQL `rsdp_test`，独立的 Redis、MinIO 和应用密钥；管理前端与后端使用同一镜像版本 |

Office 测试环境使用主机回环端口 3003（根路径）和 3004（子路径镜像），RSDP 测试 API 使用回环端口 3200，管理前端使用回环端口 3201。[Nginx 测试站点配置](../../deploy/nginx-office-test.conf) 将两个测试子域名转发到各自的实例；RSDP 的 `/api/` 仍直达测试后端，其他路径由管理前端提供 SPA 页面。应用认证、数据库和上传目录按实例分开。RSDP 与 Office 的测试账号分属各自的账号系统。

## 发布和本地联调

Jenkins 任务使用 Pipeline script from SCM，分支 `*/test`，脚本路径 `Jenkinsfile.test`。流水线每分钟检查一次 SCM，仅在 `test` 有新提交时触发构建，Java 测试和镜像构建通过后自动发布到 Office 测试环境，不再需要 `DEPLOY` 参数。手动构建同样自动发布。多个快速提交可能合并为一次构建，以实际检出的提交为准。首次安装先准备 RSDP 测试商品服务、测试账号、两个 HTTPS 入口和服务器专用配置，再发布 Office。

本地运行 Office 时，可以通过根目录 `.env` 指向同一个测试商品源，然后重启本地 Java 后端：

```dotenv
RSDP_MAIN_BASE_URL=https://rsdp-test.rooom.vip
RSDP_MAIN_USERNAME=office_test_reader
RSDP_MAIN_PASSWORD=<测试商品只读账号密码>
```

本地项目等 Office 数据仍由本地数据库保存。测试商品账号凭据通过团队内部渠道提供。连接验收使用测试库中的商品校验列表和详情，同时检查正式应用容器的状态。

## 2026-11-17 服务器验证

- 两个测试子域名已启用 HTTPS。测试商品服务使用服务器现有的 RSDP 镜像 `5129f2bb5a16`，在独立 `rsdp_test` 空库执行 27 条 Flyway 迁移。通过真实商品 API 创建了三件带尺寸和报价的样品。正式 RSDP 库查询结果中样品数为零。
- Jenkins `rsdp-office-test` 第 3 次构建部署成功，运行版本为 `d404ce0db24e`。Java 执行 277 项，0 失败、0 错误、3 跳过；Office 测试实例五个容器健康。首次构建继承了旧 Jenkins 任务的属性记录，已从测试任务移除。公网回归发现根路径部署时工作区请求错误回退到浏览器的 localhost，已修复并随第 3 次构建发布。
- `office_test` 完成数据库迁移及初始化，包含一个测试管理员、四个项目测试账号及示例项目。Chromium 已验证测试站匿名跳登录、管理员入口、经销商登录、示例项目和三件测试商品。正式 RSDP 与 Office 容器保持原运行实例，两个正式 HTTPS 入口返回 200。
- 本机 Office 的上游改为测试 RSDP HTTPS 服务。浏览器商品库展示三件样品，实际本机 Office API 验证三个商品的列表、详情和变体规格。测试商品读取账号的写入请求返回 403。

## 2026-11-17 商品图片代理返回 502

- 用商品 `OF-TBD-0016` 复现。RSDP 测试站直接读取两张图片均返回 200，Office 图片代理重复发送 `Transfer-Encoding: chunked`，测试站 Nginx 拒绝响应并返回 502。
- 二进制代理重新构造响应，仅转发适用的内容和缓存头，由 Office 发送自己的传输头。Java 回归 278 项、0 失败、0 错误、3 跳过。
- 从 `test` 分支部署 `99e00f385492`。公网验证两张 Office 代理图片均返回 200，响应字节与 RSDP 一致，未登录请求返回 401。Chromium 验证商品主图、两张缩略图和点击切换到原图均正常。

## 2026-11-18 测试分支自动部署

PR #2/#3/#4 已合入 `test`。测试任务每分钟检查新提交，构建成功后自动部署，不再需要手动发布参数。第 4 次 SCM 自动构建部署 `714b2e9628a8` 成功；容器健康、真实账号登录、工作台和侧栏拖拽验证通过。正式任务和服务保持原配置及容器。过程、已知问题和验证范围见 [DEPLOY-006](DEPLOY-006-test-auto-deploy.md)。

## 2026-11-19 RSDP 测试管理界面

此前 `rsdp-test.rooom.vip` 仅提供 `/api/`，浏览器首页按配置返回 404。现已增加与测试后端同版本的管理前端，首页、登录和商品列表可访问。真实账号登录、10 行商品展示及全库接口返回 185 件商品均通过，API 请求连接测试 RSDP 同源地址。原有运行容器均未重启。配置、备份和验证记录见 [DEPLOY-007](DEPLOY-007-catalog-test-web.md)。

Office 测试流水线将 `NUXT_PUBLIC_RSDP_WEB_URL=https://rsdp-test.rooom.vip` 传给两个静态前端镜像，使商品库和导入记录的管理链接进入 RSDP 测试站。
