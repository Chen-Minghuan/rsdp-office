package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectMember;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

@Mapper
public interface OfficeProjectMemberMapper extends BaseMapper<OfficeProjectMember> {
    @Select("""
        select exists (
            select 1 from office_project_member m
            join office_design_project p on p.project_id = m.project_id
            join office_workspace w on w.workspace_id = p.workspace_id
            where m.user_id = #{userId} and m.role = 'LEADER'
              and (m.permission_flags & #{readFlag}) <> 0
              and p.workspace_id = #{workspaceId} and w.workspace_type = 'DEALER'
        )
        """)
    boolean leadsReadableDealerProject(@Param("userId") String userId, @Param("workspaceId") String workspaceId,
                                       @Param("readFlag") int readFlag);

    @Select("""
        select ds.workspace_id from office_dealer_salesperson ds
        join office_workspace w on w.workspace_id = ds.workspace_id and w.workspace_type = 'DEALER'
        where ds.salesperson_id = #{userId}
        """)
    List<String> visibleDealerIds(String userId);

    @Select("""
        select ds.salesperson_id from office_dealer_salesperson ds
        join office_workspace w on w.workspace_id = ds.workspace_id and w.workspace_type = 'DEALER'
        where ds.workspace_id = #{workspaceId}
        """)
    List<String> visibleSalespersonIds(String workspaceId);

    /** 与管理员撤销可见范围采用相同加锁顺序，先锁关联，再锁项目。 */
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select("""
        <script>
        select ds.salesperson_id from office_dealer_salesperson ds
        join office_workspace w on w.workspace_id = ds.workspace_id and w.workspace_type = 'DEALER'
        where ds.workspace_id = #{workspaceId} and ds.salesperson_id in
        <foreach collection="userIds" item="userId" open="(" separator="," close=")">#{userId}</foreach>
        order by ds.salesperson_id for key share of ds
        </script>
        """)
    List<String> lockVisibleSalespeople(@Param("workspaceId") String workspaceId, @Param("userIds") Collection<String> userIds);

    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select("select 1 from pg_advisory_xact_lock(hashtextextended(#{projectId}, 391706))")
    int lockProjectMembers(String projectId);
}
