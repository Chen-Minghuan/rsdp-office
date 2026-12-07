-- 本机删除同步商品后保留墓碑，源端后续 revision 变化不得把它重新导入并默认上架。
alter table office_product_sync_state add column if not exists deleted_at timestamptz;

-- 修复存量：旧删除只删本地行，同步检查点仍在，源端下次变更就会重导。
update office_product_sync_state s
set deleted_at = coalesce(s.last_success_at, now())
where s.deleted_at is null
  and s.status = 'SYNCED'
  and not exists (
      select 1 from office_product p
      where p.workspace_id = s.workspace_id
        and p.product_id = coalesce(s.local_product_id, s.product_id)
  );
