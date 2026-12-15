# FIX-002 Nuxt 启动横幅拼接 Windows 路径并报 Invalid URL

状态：本地缓存已修复并验证，待用户重启 3000 前端确认
更新日期：2026-12-10
负责人：hxy（AI 会话）
基线/交付版本：工作区（分支 hxy/nearby-notify）；无源码改动

## 问题与根因

启动前端时出现：

```text
Local http://localhost:3000D:/git/gitlujing/Git/office/ ~
ERROR Invalid URL
```

堆栈指向 `@nuxt/cli` 的 `resolveDevServerDefaults()`：它对 listener 返回的地址执行 `new URL(u).hostname`。

直接原因是 `frontend/node_modules/.cache/nuxt/dev-server.json` 保存了脏数据：

```json
{"port":3000,"https":false,"baseURL":"D:/git/gitlujing/Git/office/","allowedHosts":["localhost"]}
```

Nuxt CLI 为提前绑定端口，会在加载 Nuxt 配置前读取该缓存，并把其中的 `baseURL` 拼到 `http://localhost:3000` 后面，随后 URL 校验失败。项目 `nuxt.config.ts`、`.env`、shell 环境变量均未配置该路径；该缓存由历史某次启动写入，具体当时的注入来源已无法从现有配置追溯。

## 处理

仅将可再生缓存中的 `baseURL` 修正为 `/`。未修改 `nuxt.config.ts`、`.env` 或 CLI 源码，未重启用户正在使用的 3000 进程。临时启动探针已删除。

## 验证

| 操作 | 结果 |
| --- | --- |
| 对原畸形地址执行 `new URL(...)` | 复现 `TypeError: Invalid URL` |
| 修正缓存后在独立 3099 端口启动 `nuxi dev` | 横幅正常显示 `http://127.0.0.1:3099/`，无 `Invalid URL` |
| 检查缓存再生成结果 | `baseURL` 保持 `/` |

当前已经运行的 3000 进程不会自动应用此修复，需要重启前端后确认横幅恢复为 `http://localhost:3000/`。
