alter table office_design_project
  add column if not exists space_structure_revision integer not null default 0;
