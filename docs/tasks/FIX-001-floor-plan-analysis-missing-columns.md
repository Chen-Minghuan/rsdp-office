# FIX-001 老库缺 floor_plan_analysis 画布布局列导致后端启动失败

状态：已编码待验证
更新日期：2026-12-10
负责人：hxy（AI 会话）
基线/交付版本：工作区（分支 hxy/nearby-notify，从 dev/hxy 切出；dev/hxy 同步 upstream/main `20d42212`）
关联：GEOM-001 画布存储；schema.sql 与增量迁移机制

## 目标与验收

触发：在已有早期数据库（本地 `localhost:5434/office`，docker 容器 `office-postgres`）上启动后端。
结果：启动不再因缺列失败，`floor_plan_analysis` 具备代码所需的全部列。
范围：仅补齐缺失列；不改表数据、不改其它表、不改查询逻辑。

- [x] 定位缺失列并补齐幂等迁移
- [ ] 用户重启后端，确认启动成功

## 问题与根因

启动报错：

```
org.postgresql.util.PSQLException: ERROR: column "confirmed_rooms" does not exist
SQL: SELECT analysis_id, ..., confirmed_rooms, ..., layout_json, layout_revision, ... FROM floor_plan_analysis WHERE deleted_at IS NULL AND (status = 'analyzing')
```

根因：`db/schema.sql` 用 `create table if not exists` 建表，`confirmed_rooms`/`layout_json`/`layout_revision` 只出现在建表语句里，**没有对应的增量迁移**；老库的表早已存在，启动期 `SchemaInitializer` 重放 schema.sql 不会为已有表补列，于是启动后的状态查询直接报错。

实测老库（只读 `information_schema` 查询）与 schema.sql 全量比对，**仅这一张表缺列，共 3 列**，其它表无缺口：

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `confirmed_rooms` | jsonb | 确认后的空间结果 |
| `layout_json` | jsonb | 画布布局快照 |
| `layout_revision` | bigint default 1 | 布局版本号 |

## 修改内容

1. 新增 `backend/src/main/resources/db/migrations/20261210_floor_plan_analysis_layout_columns.sql`，三条 `alter table ... add column if not exists`，幂等可重复执行。
2. `SchemaInitializer.init()` 在既有迁移之后、`connection.commit()` 之前登记该迁移，沿用 `EncodedResource` + `--` 注释分隔的既有写法。

生效方式：**重启后端即可**——`SchemaInitializer` 的 `@PostConstruct` 会在启动期自动执行该迁移。未对数据库做任何手动写入。

## 验证记录

| 日期 | 环境 | 命令或操作 | 结果 | 未覆盖项 |
| --- | --- | --- | --- | --- |
| 2026-12-10 | 本地 docker `office-postgres`（localhost:5434/office） | 只读查询 `information_schema.columns` + schema.sql 全量比对脚本（临时，已删） | 确认仅缺 3 列 | — |
| 2026-12-10 | 同上 | 迁移 SQL 在事务内执行后 `rollback`（dry-run） | 语法通过，`ON_ERROR_STOP=1` 下无错误；**回滚，未留下任何改动** | 真实执行待启动期自动完成 |
| 2026-12-10 | 工作区 | `mvn -f backend/pom.xml compile` | 通过（exit 0，无告警输出） | 未跑全量 `mvn test`（改动仅为迁移登记） |

## 交付与下一步

用户重启后端，确认启动成功并可进入空间核对页。若后续其它环境（测试站/正式）存在同样的老库，同一迁移会在其启动期自动补齐，无需手工 SQL。

另注：本次问题与 UI-001 提示改造无关，是 origin/main 既有代码与老库结构不匹配；任何分支在该库上启动都会复现。
