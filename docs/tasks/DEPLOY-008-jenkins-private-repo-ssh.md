# DEPLOY-008 Jenkins 私有仓库 SSH 拉取

日期：2026-12-08
状态：SSH 拉取、测试分支构建部署和健康检查通过；真实登录验证受现有凭据限制

## 问题与范围

Jenkins 测试任务第 29 次构建在读取 Jenkinsfile 前失败：GitHub 仓库当前为 private，两个 Office 任务均未配置 credentialsId，jenkins 用户仍将 GitHub HTTPS 改写为 ghfast.top 公共镜像，匿名读取被拒绝。
用户已将服务器生成的专用部署公钥添加到仓库，并授权切换拉取方式、验证 test 构建部署。

## 实施

- 私钥只保存在服务器 `/var/lib/jenkins/.ssh/rsdp_office_readonly_ed25519`，属 jenkins、权限 0600；公钥登记为本仓库部署密钥，不复制本机个人 GitHub token。
- SSH 别名 `github-rsdp-office` 使用 `ssh.github.com:443`、专用 IdentityFile、IdentitiesOnly、BatchMode 和严格主机密钥校验；known_hosts 的三种公钥从 GitHub 官方 `/meta` API 经 TLS 获取。
- 只为 `https://github.com/Chen-Minghuan/rsdp-office.git` 增加更长匹配的 URL 改写，指向 `ssh://git@github-rsdp-office/Chen-Minghuan/rsdp-office.git`。其他仓库规则不变；root 配置不变。
- 改动前备份 jenkins 的 `.gitconfig`，保存两个 Jenkins 任务配置摘要和全部运行容器基线：`/opt/rsdp-office-test/backups/git-auth-20261208T111232Z/`。
- 未修改 Jenkins 任务 XML、正式发布门禁或业务配置，未重启 Jenkins。main/test 共用仓库均可用新认证，是否构建及部署继续由原任务规则决定。

## 验证

- 以 jenkins 用户通过显式 SSH 地址和原 HTTPS 地址执行 `git ls-remote` 均通过，main/test 同为 `ff9b042f960c1f47a222e8f4d0d69d053cfb66fd`。
- 两个任务配置 SHA256 与修改前一致。
- 测试任务第 30 次构建由 SCM 自动触发，检出 `ff9b042f`，读取 Jenkinsfile 和预检查通过。
- Java 阶段 BUILD SUCCESS，95 份 JUnit 报告汇总 714 项：647 通过、67 跳过、0 失败、0 错误。60 项因缺少 RSDP_TEST_POSTGRES_URL 跳过，7 项因缺少 RSDP_TEST_DATABASE_URL 跳过；不算对应数据库集成验收。
- [Jenkins 第 30 次构建](http://101.200.81.123:8080/job/rsdp-office-test/30/) 最终 SUCCESS，耗时 556723 ms；Java、镜像构建和 Deploy test 均完成。两个前端执行 `pnpm generate` 成功，后端和 CAD 镜像构建成功；未运行独立 CAD 金样本测试、lint/typecheck 或 UI mock 回归。
- 应用四个镜像及 `/opt/rsdp-office-test/release/current-image-tag` 均为 `ff9b042f960c`，测试站五个容器（含 PostgreSQL）全部 healthy。
- 数据库备份 `/opt/rsdp-office-test/backups/20261208T112132Z-ff9b042f960c.sql.gz`，40047258 字节，独立执行 `gzip -t` 通过。
- 真实 HTTPS：`/healthz`、首页、`/login`、`/canvas/` 及首页引用的静态资源均为 200；匿名 `/api/auth/me` 和 `/api/v1/office/projects` 均为 401。
- 真实登录尝试未通过：服务器 .env 中的引导密码登录现有管理员返回 HTTP/code 401。进一步读取运行容器的实际引导配置，按现有 PBKDF2 协议在内存中核对，确认与数据库中的管理员密码哈希不匹配；未打印密码/哈希，未重置账号或密码。不能据此声称真实会话/项目读回验证通过。
- 比较本次部署前 SQL 备份与部署后数据库：13 个账号的 user_id、username、password_hash 和 status 全部一致；新增测试账号保留。身份、密码或状态未被本次迁移改变。
- 正式 Office 五个容器的 ID/镜像与改动前完全一致；两个 Jenkins 任务 XML 摘要也保持一致，未重启 Jenkins、未部署正式环境。
- 远程 main/test 和本地 main 均保持 `ff9b042f`；本次服务器修复不需要源码推送，本地记录不触发额外流水线，保留既有未提交改动。

## 回退范围

备份保留原 jenkins `.gitconfig`。如后续更换部署密钥，先验证新密钥读取，再替换该仓库的 IdentityFile 或 URL 改写；不要恢复成对私有仓库无效的公共镜像匿名读取。服务器修复未改任务 XML或应用数据库配置，GitHub 部署密钥生命周期由仓库管理员维护。
