-- L2 商品示意模型按需生成任务（单线程执行，幂等建表）
create table if not exists office_l2_asset_job (
  product_id varchar(96) primary key,
  status varchar(16) not null,
  message varchar(500),
  updated_at timestamp with time zone not null default now(),
  generator_version integer not null default 1
);

alter table office_l2_asset_job add column if not exists generator_version integer not null default 1;
