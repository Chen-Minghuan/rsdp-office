CREATE TABLE IF NOT EXISTS office_homepage_entry (
    slot varchar(40) PRIMARY KEY,
    revision varchar(36) NOT NULL,
    payload jsonb,
    image_bytes bytea,
    image_type varchar(16),
    updated_at timestamptz NOT NULL DEFAULT current_timestamp,
    CONSTRAINT office_homepage_entry_content CHECK (
        (slot LIKE 'image/%' AND payload IS NULL AND image_bytes IS NOT NULL AND image_type IS NOT NULL)
        OR (slot NOT LIKE 'image/%' AND payload IS NOT NULL AND image_bytes IS NULL AND image_type IS NULL)
    )
);
