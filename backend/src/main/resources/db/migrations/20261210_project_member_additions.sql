-- 记录实际添加人。历史关系保持空值，移除添加人或注销账号均不影响其他成员。
ALTER TABLE office_project_member ADD COLUMN IF NOT EXISTS added_by VARCHAR(64);
