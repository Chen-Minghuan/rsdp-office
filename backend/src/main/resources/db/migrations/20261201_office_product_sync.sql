create table if not exists office_product_sync_state (
    source varchar(128) not null,
    workspace_id varchar(64) not null references office_workspace(workspace_id),
    product_id varchar(64) not null,
    source_revision integer not null default 0,
    local_revision integer,
    local_updated_at timestamptz,
    status varchar(16) not null check (status in ('SYNCED', 'CONFLICT', 'FAILED')),
    error_code varchar(80),
    attempts integer not null default 0,
    next_attempt_at timestamptz not null default now(),
    last_success_at timestamptz,
    primary key (source, workspace_id, product_id)
);
alter table office_product_sync_state add column if not exists local_product_id varchar(64);
alter table office_product_sync_state add column if not exists local_variant_ids jsonb not null default '{}';
alter table office_product_sync_state add column if not exists local_image_ids jsonb not null default '{}';
create unique index if not exists office_product_sync_local_link
    on office_product_sync_state(workspace_id, local_product_id) where local_product_id is not null;
create table if not exists office_product_sync_run (
    source varchar(128) not null,
    workspace_id varchar(64) not null references office_workspace(workspace_id),
    status varchar(16) not null,
    started_at timestamptz,
    finished_at timestamptz,
    last_success_at timestamptz,
    error_code varchar(80),
    consecutive_failures integer not null default 0,
    next_attempt_at timestamptz not null default now(),
    primary key (source, workspace_id)
);
-- Carry over only product mirror checkpoints from the retired development tool.
-- Keep the old expected local version, so a local edit still raises a conflict.
do $migration$
begin
    if to_regclass('office_dev_product_sync') is not null then
        insert into office_product_sync_state
            (source, workspace_id, product_id, source_revision, local_revision, local_updated_at, status, last_success_at)
        select source, workspace_id, product_id, (version->>0)::integer,
            (version->>0)::integer, (version->>1)::timestamptz, 'SYNCED', synced_at
        from office_dev_product_sync on conflict do nothing;
        drop table office_dev_product_sync;
    end if;
end
$migration$;
