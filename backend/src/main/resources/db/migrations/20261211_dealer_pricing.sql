-- 存量 reference_price 继续保存商品库售价。不得以售价回填成本，也不改历史报价。
alter table office_product_variant add column if not exists factory_price numeric(12,2)
    check (factory_price > 0 and factory_price <> 'NaN'::numeric);

alter table office_workspace
    add column if not exists pricing_coefficient numeric(7,4) not null default 1.2000
        check (pricing_coefficient > 0 and pricing_coefficient <= 100),
    add column if not exists pricing_version integer not null default 1 check (pricing_version > 0);

-- 空值表示跟随本区。跨表下限在持有工作区锁时由服务端校验，读取同样取两者较大值。
alter table office_design_project
    add column if not exists pricing_coefficient numeric(7,4)
        check (pricing_coefficient > 0 and pricing_coefficient <= 100),
    add column if not exists pricing_version integer not null default 1 check (pricing_version > 0);

do $$
begin
    if not exists (select 1 from pg_constraint where conrelid = 'office_user'::regclass
                   and conname = 'ck_office_data_entry_account') then
        alter table office_user add constraint ck_office_data_entry_account check (
            role <> 'DATA_ENTRY' or (workspace_id is not null and source is not distinct from 'DATA_ENTRY'
            and product_entry_enabled and not is_system_admin)
        );
    end if;
end $$;
