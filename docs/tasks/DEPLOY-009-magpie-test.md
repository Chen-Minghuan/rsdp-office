# DEPLOY-009 测试站商品定位使用 Magpie

2026-12-31。业务基线为 `7ca0479f`，上一个测试版本为 `83d965e4`。本次通过测试分支的 Jenkins 流水线发布，正式任务、站点和数据库不变。

## 路由范围

- [测试流水线](../../Jenkinsfile.test) 设置 `RSDP_TEST_MAGPIE=1`。[发布脚本](../../scripts/deploy.sh) 校验项目名、部署目录和环境文件，只给测试项目叠加 [Compose 配置](../../deploy/compose.magpie.test.yaml)。归档保留两份 Compose 文件，手工核查发布版本时也须同时指定它们。
- 商品定位的整图、局部补查和重试选择 `magpie-location`。网关按 `group/office-location` 的成员顺序先用 Hydrogen，失败时可转 Qwen3-VL-Plus。非流式慢请求不保证按固定秒数切换。
- 定位实例默认停用，无共享网关回退，不出现在参考原图摆位列表里。审核、参考图摆位和图纸识别保留独立原配置。Nano Banana 3 单独连接原中转站，只有装修底图加已选商品、具备实例投影等条件的任务才会进入自动定位。

## 测试服务器前提

Docker 内网 `magpie-office_clients` 的别名 `magpie-office.internal` 指向 HTTPS 代理。只给后端增加第二张网卡，默认出口保持不变。管理面不对公网开放。挂载由 Docker 守护进程执行，不把密钥写入工作区、镜像、日志或 release。

| 服务器路径 | 用途 |
| --- | --- |
| `/opt/magpie/office-test/cacerts` | Java 信任库，保留公共根证书并加入网关证书 |
| `/opt/magpie/secrets/office-test-location.key` | 仅能使用定位路由组的网关密钥 |
| `/opt/rsdp-office-test/credentials/nano-banana.key` | 直连生图渠道的供应商密钥，独立于定位密钥 |

服务器端密钥文件仅 root 可读。轮换密钥或证书后重新创建后端并核查模型目录。镜像更新时同步检查信任库。不要将 Magpie 的定位密钥用于生图。

## 发布和回退

在停旧服务之前，用待发布后端镜像执行 `LocationGatewayCheck`。它只绑定新配置，验证定位和生图隔离、TLS 和受限模型目录，不启动业务组件、执行数据库迁移或调用收费模型。预检失败时保留旧服务。发布仍使用原数据库备份、迁移和健康检查。上线后核对两个前端、匿名认证、历史数据计数、定位网关记录和正式容器标识。

回退定位时保留生图独立设置，将定位改成已配置的直连实例并同步调整对应预检，或恢复上一测试版本的 Compose 和镜像。新版本含数据库变更，回退前先核查新写入和旧版本兼容性。不直接用旧备份覆盖运行中的测试库。

发布前已完成 55 项定向 Java 测试、JAR 打包、测试环境 Compose 校验和 Jenkins 账号下的真实网关预检。完整构建与部署结果以对应 Jenkins 构建记录为准。

## 首次发布复核

Jenkins 测试任务第 44 次构建成功。测试后端使用两张合成图调用定位服务，网关记录 Hydrogen 返回 HTTP 200，F1 定位成功。未使用客户项目图纸。

登录复核发现，新版基础 Compose 传入的空 `RSDP_VISION_API_KEY` 和 `RSDP_VISION_BASE_URL` 覆盖了 Spring 的百炼配置。仅在测试覆盖文件中清除这两个容器变量，保留服务器 .env 变量名，将其映射到 `RSDP_VISION_OPEN_AI_API_KEY` 和 `RSDP_VISION_OPEN_AI_BASE_URL`。独立容器已校验默认和自定义图纸网关两种绑定。每次发布后核对图纸列表含 Qwen4-Max、参考图摆位沿用原模型、定位组未出现在这两个列表。正式站后续升级前也需检查此项。
