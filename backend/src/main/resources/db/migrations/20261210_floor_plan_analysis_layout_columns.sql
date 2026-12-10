-- 老库补齐 floor_plan_analysis 的画布布局字段。
-- schema.sql 使用 create table if not exists，已有表不会补列，需要显式增量迁移。
alter table floor_plan_analysis add column if not exists confirmed_rooms jsonb;
alter table floor_plan_analysis add column if not exists layout_json jsonb;
alter table floor_plan_analysis add column if not exists layout_revision bigint default 1;
