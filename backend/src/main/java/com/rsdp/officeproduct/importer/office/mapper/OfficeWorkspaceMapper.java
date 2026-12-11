package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.product.LocalProductVisibility;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface OfficeWorkspaceMapper extends BaseMapper<OfficeWorkspace> {
    @Select("select exists(select 1 from office_user where workspace_id = #{workspaceId} and role = 'DATA_ENTRY')")
    boolean hasDataEntryUsers(String workspaceId);

    @Select("select exists(select 1 from office_dealer_team where workspace_id = #{workspaceId})")
    boolean hasTeams(String workspaceId);

    @Select("select exists(select 1 from office_dealer_team where leader_user_id = #{userId})")
    boolean leadsTeam(String userId);

    /** 账号启停和删除也会改变可加入项目的名单，与项目选组按相同顺序锁小组。 */
    @Update("""
        with affected as (
            select t.team_id from office_dealer_team t
            join office_dealer_team_member m on m.team_id = t.team_id
            where m.user_id = #{userId} order by t.team_id for update of t
        )
        update office_dealer_team t set version = version + 1, updated_at = now()
        from affected where t.team_id = affected.team_id
        """)
    int invalidateTeamRosters(String userId);

    @Select("select exists(select 1 from office_dealer_salesperson where workspace_id = #{workspaceId})")
    boolean hasSalespeople(String workspaceId);

    /** 转为工厂时使已打开的授权表单一并失效，转回经销商也须重新授权。 */
    @Update("""
        insert into office_dealer_oversight(workspace_id) values (#{workspaceId})
        on conflict (workspace_id) do update
        set business_enabled = false, finance_enabled = false,
            version = office_dealer_oversight.version + 1, updated_at = now()
        """)
    int resetOversightGrants(String workspaceId);

    @Select("select workspace_type from office_workspace where workspace_id = #{workspaceId} for no key update")
    String lockWorkspaceType(String workspaceId);

    @Select("select 1 from pg_advisory_xact_lock(hashtextextended('" + LocalProductVisibility.WRITE_LOCK + "', 0))")
    int lockProductCatalog();

    @Select("select 1 from pg_advisory_xact_lock(20418025)")
    int lockDealerSlots();

    @Select("""
        select slot from generate_series(1, 20) as slot
        where not exists (select 1 from office_workspace where dealer_slot_no = slot)
        order by slot limit 1
        """)
    Integer nextDealerSlot();
}
