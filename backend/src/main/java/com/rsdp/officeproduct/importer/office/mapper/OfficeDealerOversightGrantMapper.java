package com.rsdp.officeproduct.importer.office.mapper;

import com.rsdp.officeproduct.importer.office.dto.DealerOversightGrants;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface OfficeDealerOversightGrantMapper {
    @Select("""
        <script>
        select w.workspace_id, coalesce(g.business_enabled, false) as business_enabled,
               coalesce(g.finance_enabled, false) as finance_enabled, coalesce(g.version, 0) as version
        from office_workspace w
        join office_user u on u.user_id = w.owner_user_id and u.workspace_id = w.workspace_id
        left join office_dealer_oversight g on g.workspace_id = w.workspace_id
        where w.workspace_id = #{workspaceId} and w.workspace_type = 'DEALER'
          and u.user_id = #{ownerId} and u.role = 'DEALER' and not u.is_system_admin and u.status = 'active'
        <if test="lockOwner">for share of u</if>
        </script>
        """)
    DealerOversightGrants forOwner(@Param("workspaceId") String workspaceId, @Param("ownerId") String ownerId,
                                   @Param("lockOwner") boolean lockOwner);

    /** 写入前服务已锁工作区并校验旧版本。冲突分支再次检查版本，不能覆盖后续撤回。 */
    @Insert("""
        insert into office_dealer_oversight(workspace_id, business_enabled, finance_enabled, version)
        values (#{workspaceId}, #{businessEnabled}, #{financeEnabled}, 1)
        on conflict (workspace_id) do update
        set business_enabled = excluded.business_enabled, finance_enabled = excluded.finance_enabled,
            version = office_dealer_oversight.version + 1, updated_at = now()
        where office_dealer_oversight.version = #{version}
        """)
    int save(DealerOversightGrants input);
}
