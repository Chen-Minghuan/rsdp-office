-- 经销商只能邀请系统管理员分配的厂家业务员。可见范围本身不授予项目权限。
CREATE TABLE IF NOT EXISTS office_dealer_salesperson (
    workspace_id varchar(64) NOT NULL REFERENCES office_workspace(workspace_id) ON DELETE CASCADE,
    salesperson_id varchar(64) NOT NULL REFERENCES office_user(user_id) ON DELETE CASCADE,
    created_at timestamp NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, salesperson_id)
);

CREATE INDEX IF NOT EXISTS idx_office_dealer_salesperson_user
    ON office_dealer_salesperson(salesperson_id, workspace_id);

-- 旧账号的来源和归属不能证明管理员已授权，因此不自动创建可见关系。
