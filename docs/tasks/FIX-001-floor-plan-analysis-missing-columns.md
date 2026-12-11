# FIX-001 老库缺 floor_plan_analysis 列的启动报错排查（补列方案已撤回）

状态：补列已撤回；原始报错的具体运行版本与旧引用尚未定位
更新日期：2026-12-11
负责人：hxy（AI 会话）
基线/交付版本：分支 `hxy/nearby-notify`；已与 `upstream/main` 的实体、SQL 和迁移策略对比
关联：GEOM-001 画布存储；schema.sql 与增量迁移机制

## 当前结论

- 2026-12-10 的启动报错和只读数据库查询是真实历史记录，但**不能再据此认定所有老库都应补齐这三列**。
- 当前 `upstream/main` 已主动退役 `confirmed_rooms`、`layout_json`、`layout_revision`：现有实体和 SQL 不再读取它们，`20261124_remove_unused_floor_plan_storage.sql` 在带历史数据保护的条件下删除这些闲置字段，并有 `LegacyStorageMigrationTest` 覆盖。
- 因此，本 PR 新增的补列迁移及 `SchemaInitializer` 登记已于 2026-12-11 撤回，不再随启动执行。main 已有的闲置存储删除迁移及登记保持不变。
- 原报错说明当时运行代码与数据库结构存在版本不一致；具体来自哪个旧实体、旧 SQL 或运行 JAR，尚未定位，不能声称原启动问题已经修复。

## 原始问题记录

触发：在已有早期数据库（本地 `localhost:5434/office`，docker 容器 `office-postgres`）上启动当时版本的后端。

启动报错：

```text
org.postgresql.util.PSQLException: ERROR: column "confirmed_rooms" does not exist
SQL: SELECT analysis_id, ..., confirmed_rooms, ..., layout_json, layout_revision, ... FROM floor_plan_analysis WHERE deleted_at IS NULL AND (status = 'analyzing')
```

2026-12-10 通过只读 `information_schema` 查询与当时工作区的 `schema.sql` 比对，记录到该表缺少三列：

| 列 | 当时 schema.sql 中的类型 | 当时字段含义 |
| --- | --- | --- |
| `confirmed_rooms` | jsonb | 确认后的空间结果 |
| `layout_json` | jsonb | 画布布局快照 |
| `layout_revision` | bigint default 1 | 布局版本号 |

这些结果只描述当时数据库与工作区的差异，不证明当前 main 仍需要这些列。原记录中“其它表无缺口”和“任何分支都会复现”的结论不再作为当前事实使用：前者只针对当时使用的比对脚本，后者已被当前 main 的实体、SQL 和删除迁移对比否定。

## 原处理及撤回原因

提交 `8c748e5a` 曾新增 `20261210_floor_plan_analysis_layout_columns.sql`，以三条 `alter table ... add column if not exists` 补列，并登记到 `SchemaInitializer.init()`。当时的 dry-run 只证明 SQL 可以执行，不能证明补列符合当前 main 的存储策略。

本次撤回：

1. 删除上述本 PR 新增的补列 SQL。
2. 删除 `SchemaInitializer` 中对应的迁移登记。
3. 保留 main 已有的 `20261124_remove_unused_floor_plan_storage.sql` 及其登记，不修改数据库、不重启后端。

## 验证记录

| 日期 | 环境 | 命令或操作 | 结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-10 | 本地 docker `office-postgres`（localhost:5434/office） | 只读查询 `information_schema.columns` + 当时 schema.sql 的比对脚本 | 记录到该表缺三列 | 不能代表当前 main 的字段需求 |
| 2026-12-10 | 同上 | 原补列 SQL 在事务内执行后 `rollback`（dry-run） | 当时语法通过；已回滚，未留下改动 | 不构成采用补列方案的验证 |
| 2026-12-10 | 当时工作区 | `mvn -f backend/pom.xml compile` | 当时通过 | 不包含本次撤回 |
| 2026-12-11 | `upstream/main` | 对比实体、schema、迁移和 `LegacyStorageMigrationTest` | 确认当前 main 已退役三列，补列方向与之冲突 | 未定位原报错来自哪个运行版本 |
| 2026-12-11 | 撤回后的工作区 | `mvn -f backend/pom.xml compile` | 通过（321 个源文件，`BUILD SUCCESS`） | 未执行数据库迁移或后端启动；未跑全量测试 |

## 后续边界

本次只撤回补列，不扩展为原启动报错的新排查。若仍需处理该报错，应根据当时的完整异常栈、实际运行代码或 JAR 版本定位旧引用，再决定是否修复；不得直接把本机缺列推广为所有环境自动补列。
