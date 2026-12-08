-- CAT-017: 本地商品普通关键词搜索的规范化与 trigram 索引。
-- 扩展固定安装在 public；索引操作类显式限定 public，避免 currentSchema 连接
-- （独立 schema 测试、按 schema 部署）的 search_path 不含 public 时启动失败。
-- 查询侧同样以 public.similarity / operator(public.%) 引用扩展对象。
create extension if not exists pg_trgm schema public;

-- NFKC 统一全半角，转小写后清理空白与常见分隔符；查询与索引必须复用同一表达式。
create or replace function office_local_search_normalize(value text)
returns text
language sql
immutable
parallel safe
as $$
    select case when value is null then null
        else regexp_replace(lower(normalize(value, NFKC)), '[[:space:]+／/、，,·._-]+', '', 'g') end
$$;

create index if not exists idx_office_product_name_search_trgm on office_product
    using gin ((office_local_search_normalize(name)) public.gin_trgm_ops);
create index if not exists idx_office_product_model_search_trgm on office_product
    using gin ((office_local_search_normalize(factory_model)) public.gin_trgm_ops);
