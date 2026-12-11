-- 小组、组员与项目归属通过组合外键保持在同一经销商工作区。
CREATE UNIQUE INDEX IF NOT EXISTS uk_office_user_workspace_user
    ON office_user(workspace_id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS uk_office_design_project_workspace_project
    ON office_design_project(workspace_id, project_id);

CREATE TABLE IF NOT EXISTS office_dealer_team (
    team_id VARCHAR(64) PRIMARY KEY,
    workspace_id VARCHAR(64) NOT NULL REFERENCES office_workspace(workspace_id),
    name VARCHAR(100) NOT NULL CHECK (name = btrim(name) AND name <> ''),
    leader_user_id VARCHAR(64) NOT NULL,
    version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (workspace_id, team_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_office_dealer_team_name
    ON office_dealer_team(workspace_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_office_dealer_team_leader
    ON office_dealer_team(leader_user_id);

CREATE TABLE IF NOT EXISTS office_dealer_team_member (
    team_id VARCHAR(64) NOT NULL,
    workspace_id VARCHAR(64) NOT NULL,
    user_id VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (team_id, user_id),
    FOREIGN KEY (workspace_id, team_id) REFERENCES office_dealer_team(workspace_id, team_id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, user_id) REFERENCES office_user(workspace_id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_office_dealer_team_member_user
    ON office_dealer_team_member(user_id, team_id);

-- 创建或换组长时允许先写小组再写成员，提交时组长必须是本组成员。
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
        WHERE conrelid = 'office_dealer_team'::regclass AND conname = 'fk_office_team_leader_member') THEN
        ALTER TABLE office_dealer_team ADD CONSTRAINT fk_office_team_leader_member
            FOREIGN KEY (team_id, leader_user_id) REFERENCES office_dealer_team_member(team_id, user_id)
            DEFERRABLE INITIALLY DEFERRED;
    END IF;
END $$;

-- 只记录小组指派。加入时的实际名单写入 office_project_member，后续调组不改变项目权限。
CREATE TABLE IF NOT EXISTS office_project_team (
    project_id VARCHAR(64) NOT NULL,
    team_id VARCHAR(64) NOT NULL,
    workspace_id VARCHAR(64) NOT NULL,
    added_by VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (project_id, team_id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES office_design_project(workspace_id, project_id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, team_id) REFERENCES office_dealer_team(workspace_id, team_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_office_project_team_by_team ON office_project_team(team_id, project_id);
