-- 监管附加权限由本区经销商主号明确授予。无记录时两项均关闭，版本为 0。
CREATE TABLE IF NOT EXISTS office_dealer_oversight (
    workspace_id VARCHAR(64) PRIMARY KEY REFERENCES office_workspace(workspace_id) ON DELETE CASCADE,
    business_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    finance_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
