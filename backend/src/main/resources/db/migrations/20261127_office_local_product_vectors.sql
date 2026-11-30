create extension if not exists vector;

create table if not exists office_product_image_embedding (
    image_id varchar(64) not null references office_product_image(image_id) on delete cascade,
    profile varchar(64) not null,
    embedding vector(1024),
    claim_id uuid,
    next_attempt_at timestamptz not null default now(),
    primary key (image_id, profile)
);
