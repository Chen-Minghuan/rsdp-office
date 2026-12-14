create table if not exists office_project_requirement_attachment (
  attachment_id varchar(64) primary key,
  project_id varchar(64) not null references office_design_project(project_id) on delete cascade,
  original_filename varchar(255) not null,
  file_extension varchar(8) not null,
  media_type varchar(128) not null,
  size_bytes bigint not null,
  sha256 char(64) not null,
  storage_key varchar(512) not null,
  parse_status varchar(16) not null,
  extracted_text text,
  text_length integer not null default 0,
  parser_version varchar(64),
  parse_error text,
  uploaded_by varchar(64),
  created_at timestamp not null default now(),
  updated_at timestamp not null default now()
);
create index if not exists idx_office_requirement_attachment_project
  on office_project_requirement_attachment(project_id, created_at, attachment_id);
