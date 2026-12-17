create table if not exists office_project_space_zone (
  zone_id varchar(64) primary key,
  project_id varchar(64) not null references office_design_project(project_id) on delete cascade,
  floor_id varchar(64) not null references office_design_floor(floor_id) on delete cascade,
  name varchar(200) not null,
  color varchar(7) not null,
  sort_order integer not null default 0,
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
create index if not exists idx_office_space_zone_floor
  on office_project_space_zone(project_id, floor_id, sort_order, zone_id);
create unique index if not exists uk_office_space_zone_name
  on office_project_space_zone(project_id, floor_id, lower(name));

create table if not exists office_project_space (
  space_id varchar(64) primary key,
  project_id varchar(64) not null references office_design_project(project_id) on delete cascade,
  floor_id varchar(64) not null references office_design_floor(floor_id) on delete cascade,
  zone_id varchar(64) references office_project_space_zone(zone_id) on delete set null,
  name varchar(200) not null,
  sort_order integer not null default 0,
  canvas_zone_id varchar(128),
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
create index if not exists idx_office_space_floor
  on office_project_space(project_id, floor_id, sort_order, space_id);
create unique index if not exists uk_office_space_name
  on office_project_space(project_id, floor_id, lower(name));
