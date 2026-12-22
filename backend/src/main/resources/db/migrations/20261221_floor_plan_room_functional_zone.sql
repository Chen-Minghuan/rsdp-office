alter table floor_plan_room
  add column if not exists functional_zone varchar(64);
