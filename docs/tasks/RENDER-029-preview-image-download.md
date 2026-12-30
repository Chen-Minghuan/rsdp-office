# RENDER-029 已生成效果图下载

2026-12-27，工作区，已修复并通过本地模拟验证，待真实登录验证。关联[效果图存储与权限](../render-configuration.md)。

## 目标与验收

在 `http://localhost:3001` 点击「下载图片」，从 `http://localhost:8082` 获取已保存的 PNG。下载应携带登录会话，保留楼层读取权限，过期会话应提示重新登录。验证下载文件名、内容及未登录响应，不重新提交生图任务。

## 定位

用户报告的 PNG 在本机存在。原下载使用默认 `fetch`，跨端口时不带 Cookie；未登录请求被 `AuthFilter` 提前返回 401，缺少跨域响应头。原 MVC 跨域规则也不支持携带凭据。此问题与供应商结果补下载无关。

## 修复与验证

- 下载沿用当前预览的图片地址，携带会话，区分登录过期、图片不可用及其他错误，不把非 PNG 响应保存成图片。后端在鉴权前通过 `CorsFilter` 为效果图 GET 请求处理本地开发来源，移除旧的单独 MVC 规则。楼层校验和同源部署路径不变。
- 修复前，使用 `Origin: http://localhost:3001` 请求原图，未登录返回 401 且无允许来源头；新增 Java 断言失败，旧前端构建也未出现重新登录提示。
- JDK 21 执行 `mvn -f backend/pom.xml "-Dtest=AuthFilterTest,ProjectAssetControllersTest" test`，11 项通过，覆盖鉴权前后响应头、无楼层权限及已授权文件读取。未执行 Java 全量。
- `frontend/` 执行 `pnpm build` 和 `pnpm e2e:render-preview` 通过。Chromium 使用随机 localhost 前端端口、模拟接口及测试 Cookie，验证 401 提示、重试下载文件名和 PNG 字节、未重复生图。
- 未重启用户运行中的后端，未使用真实账号或调用生图供应商。重启后端并刷新前端后，可在原效果图历史记录点击「下载图片」复核。
