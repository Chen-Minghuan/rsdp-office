create table if not exists office_space_category_rule (
    project_id varchar(64) not null references office_design_project(project_id) on delete cascade,
    name varchar(40) not null,
    generation varchar(36),
    available boolean not null,
    primary key (project_id, name)
);
