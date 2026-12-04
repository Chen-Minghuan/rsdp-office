alter table office_product add column if not exists shelf_status varchar(8) not null default 'on';
alter table office_product drop constraint if exists office_product_shelf_status_check;
alter table office_product add constraint office_product_shelf_status_check check (shelf_status in ('on', 'off'));
create index if not exists idx_office_product_shelf_status
    on office_product(workspace_id, shelf_status, updated_at desc, product_id);

create table if not exists office_product_shelf_batch (
    workspace_id varchar(64) not null references office_workspace(workspace_id),
    batch_id uuid not null,
    actor_id varchar(64) not null references office_user(user_id),
    target_status varchar(8) not null,
    request_hash varchar(64) not null,
    result jsonb not null,
    created_at timestamptz not null default now(),
    primary key (workspace_id, batch_id)
);
