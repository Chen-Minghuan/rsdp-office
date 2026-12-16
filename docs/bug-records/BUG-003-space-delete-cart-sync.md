# BUG-003 删除空间后的选品同步与只读入口

日期：2026-12-16
分支：`hxy/batch-delete`
关联任务：[GEOM-010](../tasks/GEOM-010-delete-spaces.md)
状态：已修复并通过构建及模拟回归，真实持久化联调待执行

## 现象

1. 删除带选品的空间后，前端清单暂时移除对应行，但普通画布保存不会删除服务端购物车；刷新可能重新读回已删除空间的选品。
2. 多个空间的家具共享同一购物车行时，按行的 `zoneId` 整行过滤会误删其他空间仍在引用的选品。
3. 非巡查项目中只有 `READ` 权限的成员仍可进入批量选择，删除按钮也会启用；store 最终拒绝写入，但页面没有一致的禁用状态。

## 根因

- 原单空间删除只过滤本地 `cart`，批量删除沿用了这一行为；画布接口与购物车接口是两份持久化状态，普通 `saveCanvas()` 不代替购物车删除或数量更新。
- 空间归属和家具引用是两种关系。共享行需要按 `productSelection.cartLineId` 统计被删家具，不能仅按购物车行的归属空间判断。
- 组件的 `readOnly` 只表示管理员巡查，未覆盖项目成员权限；store 的权限门禁正确，但按钮可用状态没有使用同一口径。

## 修复

- 在 `utils/cartLineReduction.ts` 增加 `planZoneCartReduction()`：先按被删家具引用扣减共享行，再删除已没有剩余家具引用的本空间行；整行删除后不再发送冗余数量更新。
- `office.deleteZones()` 应用统一计划，并通过现有串行 `syncCartLineReductions()` 发送购物车 PUT/DELETE。撤销和重做继续使用既有历史同步，恢复 POST 和再次删除保持同一顺序队列。
- 批量入口使用 `authEnabled`、用户角色和 `projectPermissionsFor()` 判定 EDIT 权限。只有 READ 时减号和删除按钮禁用，函数入口同步拦截，权限变化清空临时勾选。
- 不修改后端接口或数据库，也不改动工作区已有的 `backend/pom.xml` 修改。

## 验证

- TDD 红灯：新增纯函数测试在旧实现报 `planZoneCartReduction is not a function`；新增 READ 权限 UI 断言在旧生产构建得到 `false !== true`。
- `pnpm test:cart-line-reduction`：10 项通过，覆盖独占行、共享行、历史手动数量、无家具引用行及其他空间保留。
- `pnpm build`：通过；保留 Node 22.19.0 版本提示、重复导入、CSS sourcemap 和 chunk 大小警告。
- `pnpm e2e:space-review`：合并 main 前通过。模拟服务端购物车记录 GET/POST/PUT/DELETE，验证跨空间共享行 2→1、撤销 1→2、整批删除/重做删除、刷新不读回旧选品及 READ 权限禁用。
- 合并 `upstream/main`（`7840d88d`）后，`pnpm e2e:batch-delete`：通过，独立覆盖上述批量删除与权限场景。main 的旧 `e2e:space-review` 仍包含已移除的排版入口，本分支保留其主干版本，不声称该旧脚本通过。
- 最终合入 `f2011fef` 后，批量状态迁入 `ReviewRoomList`，构建、独立批量删除、房间编辑、测距及总览上传模拟回归通过；总览上传首次延迟请求超时，原样重跑通过。
- `pnpm e2e:delete-modules`：通过，既有家具共享行、延迟响应、切楼层和历史恢复行为未回归。
- `pnpm e2e:project-permissions`：通过，API 全部模拟。
- 本地免登录开发预览注入两个测试空间：勾选后删除启用，删除只增加一条撤销记录和一次修订，一次撤销恢复两个空间。未执行真实业务删除。
- `git diff --check`：通过。

## 遗留与边界

- 所有购物车接口断言均为模拟 API；真实后端、数据库、多账号 Cookie 和人工业务验收未执行。
- 购物车同步沿用现有逐行队列和失败告警机制，本次没有改成画布与购物车的跨接口事务。
- 功能提交已推送 `hxy/batch-delete`；真实业务验收未完成，未部署。
