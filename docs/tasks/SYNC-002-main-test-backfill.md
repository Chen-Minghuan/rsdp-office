# SYNC-002 main/test 差异补齐与本地主分支同步

日期：2026-12-08
状态：构建、模拟 UI 与配置检查通过，按用户授权同步分支

## 目标与范围

按用户要求补齐远程 main，同步本地 main；后续明确要求远程 test 与 main 指向同一提交。
基线 main=7fb7b198、test=cdbf038b。main 是 test 的祖先，test 额外 30 个提交、最终 13 个文件有差异。

- 保留 test 的提交历史，在独立工作树从 main 快进到 test，再补充本次记录；普通原子推送同时更新远程 main/test，不强推。
- 三个前端文件按路由名称识别画布、项目工作台和设计模式，修复静态站尾斜杠路由的导航、空间列表和楼层切换行为。
- Compose 和 Dockerfile 保留 NUXT_PUBLIC_RSDP_WEB_URL 构建参数；默认空值，具体测试域名仅由 Jenkinsfile.test 设置。当前 useRsdpWeb 无调用方，不将历史管理链接说明当作当前生效行为。
- 测试商品管理前端容器、测试 Nginx 和相关历史验证记录一并保留；这些文件继续仅服务于测试环境。
- 不改 Java/CAD、接口、数据库和设计几何；不将当前主工作区未提交的效果图等修改纳入提交。
- 保留正式流水线手动发布门禁。本次不主动部署服务器；test 的 SCM 自动发布以 Jenkins 实际结果为准。

## 验证与交付

- 隔离工作树安装冻结依赖后，`VITE_AUTH_ENABLED=1 pnpm build` 通过；存在既有重复自动导入与构建提示，不声称独立 typecheck/lint 通过。
- Microsoft Edge 无头浏览器下，`pnpm e2e:workflows`、`MOCK_API=1 pnpm e2e:smoke`、`pnpm e2e:project-floors`、`pnpm e2e:product-scheme` 全部通过，均为模拟 API。
- 使用占位环境变量渲染两个 Compose 文件通过：通用 Compose 验证默认空管理站地址与显式测试地址，两种情况下两个前端构建参数均正确；测试商品 Compose 包含 3201 管理前端。
- `bash -n scripts/deploy.sh`、任务和部署文档相对链接、`git diff --check` 通过。
- 初次临时扩展楼层用例时，在依赖本地草稿且 GET canvas 返回 null 的夹具上插入全页刷新，空间列表等待超时。该夹具未模拟画布持久回读，不能据此判定刷新功能通过；改用已有产品选型用例的服务端画布模拟做专项，临时脚本不提交。
- 尾斜杠专项通过：临时复用产品选型模拟脚本，将空间核对和产品选型入口改为 `/canvas/` 并全页刷新，核验楼层空间列表可见及完整产品选型流程；使用模拟服务端画布回读，临时脚本已删除。
- Java/CAD 代码与原 main 一致，未重跑 Java/CAD；真实服务、服务器部署和业务验收未执行。
本地 main 更新前备份未提交补丁与未跟踪文件摘要，预检查补丁可在新基线上应用；更新后核对改动保留。
