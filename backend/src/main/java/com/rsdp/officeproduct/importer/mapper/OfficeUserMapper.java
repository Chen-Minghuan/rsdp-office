package com.rsdp.officeproduct.importer.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface OfficeUserMapper extends BaseMapper<OfficeUser> {
    @Insert("""
        insert into office_user (user_id, username, password_hash, display_name, role, status)
        values ('LOCAL-DEV', '__rsdp_local_favorites__', '!', '本地开发收藏', 'USER', 'disabled')
        on conflict (user_id) do nothing
        """)
    int insertLocalFavoriteUser();

    @Select("""
        select exists (
            select 1 from office_user u join office_workspace w on w.workspace_id = u.workspace_id
            where u.user_id = #{userId} and u.workspace_id = #{workspaceId}
              and u.role = 'USER' and u.status = 'active' and not u.is_system_admin
              and upper(u.source) is distinct from 'FACTORY_SALES'
              and u.product_entry_enabled and w.workspace_type = 'FACTORY'
        )
        """)
    boolean hasFactoryProductEntry(@Param("userId") String userId, @Param("workspaceId") String workspaceId);

    @Update("""
        update office_user set product_entry_enabled = false, updated_at = current_timestamp
        where workspace_id = #{workspaceId} and role = 'USER' and not is_system_admin
          and upper(source) is distinct from 'FACTORY_SALES' and product_entry_enabled
        """)
    int revokeEmployeeProductEntry(String workspaceId);
}
