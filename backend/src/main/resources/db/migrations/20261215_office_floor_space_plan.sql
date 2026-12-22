create table if not exists office_floor_space_plan (
    floor_id varchar(64) primary key references office_design_floor(floor_id) on delete cascade,
    revision integer not null check (revision > 0),
    nodes jsonb not null check (jsonb_typeof(nodes) = 'array')
);
