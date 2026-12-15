-- 项目动态和业务记录同事务保存。历史内容只从有明确时间和项目归属的记录恢复。
DO $$
BEGIN
    IF to_regclass('office_project_activity') IS NOT NULL THEN
        RETURN;
    END IF;

    CREATE TABLE office_project_activity (
        activity_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        project_id varchar(64) NOT NULL REFERENCES office_design_project(project_id) ON DELETE CASCADE,
        event_type varchar(32) NOT NULL CHECK (event_type IN (
            'PROJECT_CREATED', 'STATUS_CHANGED', 'MEMBERS_ADDED', 'MEMBERS_REMOVED', 'LEADER_CHANGED',
            'RECOGNITION_COMPLETED', 'PROPOSAL_CONFIRMED', 'PROPOSAL_INVALIDATED', 'QUOTATION_CONFIRMED'
        )),
        actor_name varchar(255),
        floor_id varchar(64),
        floor_name varchar(200),
        detail varchar(200),
        occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        source_key varchar(128) UNIQUE
    );
    CREATE INDEX idx_office_activity_project_time
        ON office_project_activity(project_id, occurred_at DESC, activity_id DESC);

    -- 旧系统未保存项目创建者，避免用当前负责人替代。
    INSERT INTO office_project_activity(project_id, event_type, occurred_at, source_key)
        SELECT project_id, 'PROJECT_CREATED', created_at AT TIME ZONE 'Asia/Shanghai', 'created:' || project_id
        FROM office_design_project;

    INSERT INTO office_project_activity(project_id, event_type, actor_name, detail, occurred_at, source_key)
        SELECT p.project_id, 'STATUS_CHANGED', u.display_name, substring(a.detail from 8),
            a.created_at AT TIME ZONE 'Asia/Shanghai', 'stage:' || a.audit_id
        FROM office_audit_log a
        JOIN office_design_project p ON p.project_id = a.target_id
        LEFT JOIN office_user u ON u.user_id = a.actor_user_id
        WHERE a.target_type = 'PROJECT' AND a.action = 'PROJECT_STATUS_CHANGED'
          AND a.detail IN ('status=DESIGNING', 'status=DELIVERING', 'status=COMPLETED');

    INSERT INTO office_project_activity(project_id, event_type, actor_name, floor_id, floor_name, occurred_at, source_key)
        SELECT f.project_id, 'RECOGNITION_COMPLETED', u.display_name, f.floor_id, f.name,
            r.ready_at AT TIME ZONE 'Asia/Shanghai', 'recognition:' || r.analysis_id || ':' || r.analysis_revision
        FROM floor_plan_scene_revision r
        JOIN floor_plan_analysis a ON a.analysis_id = r.analysis_id
        JOIN office_design_floor f ON f.floor_id = a.project_id
        LEFT JOIN office_user u ON u.username = r.created_by
        WHERE r.revision_trigger = 'INITIAL_PARSE' AND r.ready_at IS NOT NULL
          AND r.parse_status IN ('SUCCESS', 'PARTIAL', 'NEEDS_REVIEW');

    INSERT INTO office_project_activity(project_id, event_type, actor_name, floor_id, floor_name, occurred_at, source_key)
        SELECT f.project_id, 'PROPOSAL_CONFIRMED', u.display_name, f.floor_id, f.name,
            c.confirmed_at AT TIME ZONE 'Asia/Shanghai', 'proposal:' || c.confirmation_id
        FROM office_proposal_confirmation c
        JOIN office_design_floor f ON f.floor_id = c.floor_id
        LEFT JOIN office_user u ON u.user_id = c.confirmed_by;

    INSERT INTO office_project_activity(project_id, event_type, actor_name, detail, occurred_at, source_key)
        SELECT p.project_id, 'QUOTATION_CONFIRMED', u.display_name, q.revision::text,
            q.created_at AT TIME ZONE 'Asia/Shanghai', 'quote:' || q.quotation_id
        FROM office_quotation q
        JOIN office_design_project p ON p.project_id = q.project_id
        LEFT JOIN office_user u ON u.user_id = q.created_by
        WHERE q.status IN ('CONFIRMED', 'SUPERSEDED');
END $$;

-- 从正常业务写入口采集里程碑，包括异步识别和楼层方案失效。
CREATE OR REPLACE FUNCTION office_capture_project_activity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'office_audit_log' THEN
        INSERT INTO office_project_activity(project_id, event_type, actor_name, detail, source_key)
            SELECT p.project_id, 'STATUS_CHANGED', u.display_name, substring(NEW.detail from 8), 'stage:' || NEW.audit_id
            FROM office_design_project p LEFT JOIN office_user u ON u.user_id = NEW.actor_user_id
            WHERE p.project_id = NEW.target_id;
    ELSIF TG_TABLE_NAME = 'floor_plan_scene_revision' THEN
        INSERT INTO office_project_activity(project_id, event_type, actor_name, floor_id, floor_name, source_key)
            SELECT f.project_id, 'RECOGNITION_COMPLETED', u.display_name, f.floor_id, f.name,
                'recognition:' || NEW.analysis_id || ':' || NEW.analysis_revision
            FROM floor_plan_analysis a JOIN office_design_floor f ON f.floor_id = a.project_id
            LEFT JOIN office_user u ON u.username = NEW.created_by
            WHERE a.analysis_id = NEW.analysis_id
            ON CONFLICT (source_key) DO NOTHING;
    ELSIF TG_TABLE_NAME = 'office_proposal_confirmation' THEN
        IF TG_OP = 'INSERT' THEN
            INSERT INTO office_project_activity(project_id, event_type, actor_name, floor_id, floor_name, source_key)
                SELECT f.project_id, 'PROPOSAL_CONFIRMED', u.display_name, f.floor_id, f.name, 'proposal:' || NEW.confirmation_id
                FROM office_design_floor f LEFT JOIN office_user u ON u.user_id = NEW.confirmed_by
                WHERE f.floor_id = NEW.floor_id;
        ELSE
            INSERT INTO office_project_activity(project_id, event_type, floor_id, floor_name, source_key)
                SELECT f.project_id, 'PROPOSAL_INVALIDATED', f.floor_id, f.name, 'retired:' || NEW.confirmation_id
                FROM office_design_floor f
                WHERE f.floor_id = NEW.floor_id
                  AND NOT EXISTS (
                      SELECT 1 FROM office_proposal_confirmation c
                      WHERE c.floor_id = NEW.floor_id
                        AND (c.confirmed_at, c.confirmation_id) > (NEW.confirmed_at, NEW.confirmation_id)
                  )
                ON CONFLICT (source_key) DO NOTHING;
        END IF;
    ELSIF TG_TABLE_NAME = 'office_quotation' THEN
        INSERT INTO office_project_activity(project_id, event_type, actor_name, detail, source_key)
            SELECT p.project_id, 'QUOTATION_CONFIRMED', u.display_name, NEW.revision::text, 'quote:' || NEW.quotation_id
            FROM office_design_project p LEFT JOIN office_user u ON u.user_id = NEW.created_by
            WHERE p.project_id = NEW.project_id;
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER office_activity_status
    AFTER INSERT ON office_audit_log FOR EACH ROW
    WHEN (NEW.target_type = 'PROJECT' AND NEW.action = 'PROJECT_STATUS_CHANGED'
        AND NEW.detail IN ('status=DESIGNING', 'status=DELIVERING', 'status=COMPLETED'))
    EXECUTE FUNCTION office_capture_project_activity();
CREATE OR REPLACE TRIGGER office_activity_recognition
    AFTER INSERT OR UPDATE OF ready_at ON floor_plan_scene_revision FOR EACH ROW
    WHEN (NEW.revision_trigger = 'INITIAL_PARSE' AND NEW.ready_at IS NOT NULL
        AND NEW.parse_status IN ('SUCCESS', 'PARTIAL', 'NEEDS_REVIEW'))
    EXECUTE FUNCTION office_capture_project_activity();
CREATE OR REPLACE TRIGGER office_activity_proposal_confirmed
    AFTER INSERT ON office_proposal_confirmation FOR EACH ROW
    EXECUTE FUNCTION office_capture_project_activity();
CREATE OR REPLACE TRIGGER office_activity_proposal_invalidated
    AFTER UPDATE OF retired ON office_proposal_confirmation FOR EACH ROW
    WHEN (NOT OLD.retired AND NEW.retired)
    EXECUTE FUNCTION office_capture_project_activity();
CREATE OR REPLACE TRIGGER office_activity_quotation
    AFTER INSERT ON office_quotation FOR EACH ROW WHEN (NEW.status = 'CONFIRMED')
    EXECUTE FUNCTION office_capture_project_activity();
