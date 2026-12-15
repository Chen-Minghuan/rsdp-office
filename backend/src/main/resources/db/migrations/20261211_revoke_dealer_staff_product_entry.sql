-- 专职录入账号、主号及工厂工作区的资料维护权限保留。
update office_user u
set product_entry_enabled = false, updated_at = current_timestamp
from office_workspace w
where u.workspace_id = w.workspace_id
  and w.workspace_type = 'DEALER'
  and u.role = 'USER'
  and not u.is_system_admin
  and upper(u.source) is distinct from 'FACTORY_SALES'
  and u.product_entry_enabled;
