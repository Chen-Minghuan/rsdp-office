alter table office_product add column if not exists product_level varchar(16);
alter table office_product alter column product_level type varchar(16);
alter table office_product drop constraint if exists office_product_level_check;
alter table office_product add constraint office_product_level_check
    check (product_level is null or product_level ~ '^(S|A|B|C)(,(S|A|B|C))*$');
