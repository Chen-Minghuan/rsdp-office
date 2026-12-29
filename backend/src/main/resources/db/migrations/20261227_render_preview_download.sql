alter table office_render_preview
    add column if not exists provider_image_url text,
    add column if not exists download_attempts integer not null default 0,
    add column if not exists next_download_at timestamp,
    add column if not exists download_lease_until timestamp,
    add column if not exists download_token varchar(64);
