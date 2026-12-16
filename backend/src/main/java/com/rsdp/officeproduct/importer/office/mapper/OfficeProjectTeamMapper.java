package com.rsdp.officeproduct.importer.office.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

@Mapper
public interface OfficeProjectTeamMapper {
    record Assignment(String projectId, String teamId, String name) {}
    record TeamVersion(String teamId, Integer version) {}
    record Employee(String teamId, String userId) {}

    @Select("""
        <script>
        select pt.project_id, pt.team_id, t.name
        from office_project_team pt join office_dealer_team t on t.team_id = pt.team_id
        where pt.project_id in
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        order by pt.project_id, t.name, pt.team_id
        </script>
        """)
    List<Assignment> assignments(@Param("ids") Collection<String> projectIds);

    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select("""
        <script>
        select t.team_id, t.version
        from office_dealer_team t join office_workspace w on w.workspace_id = t.workspace_id
        where t.workspace_id = #{workspaceId} and w.workspace_type = 'DEALER' and t.team_id in
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        order by t.team_id for share of t
        </script>
        """)
    List<TeamVersion> lockTeams(@Param("workspaceId") String workspaceId, @Param("ids") Collection<String> ids);

    @Select("""
        <script>
        select tm.team_id, tm.user_id from office_dealer_team_member tm
        join office_user u on u.user_id = tm.user_id and u.workspace_id = tm.workspace_id
        where tm.workspace_id = #{workspaceId} and u.role = 'USER' and u.status = 'active'
            and not u.is_system_admin and (u.source is null or u.source = 'DEALER_STAFF') and tm.team_id in
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        order by tm.user_id
        </script>
        """)
    List<Employee> activeEmployees(@Param("workspaceId") String workspaceId, @Param("ids") Collection<String> ids);

    @Insert("""
        <script>
        insert into office_project_team(workspace_id, project_id, team_id, added_by) values
        <foreach collection="ids" item="id" separator=",">
            (#{workspaceId}, #{projectId}, #{id}, #{actor})
        </foreach>
        </script>
        """)
    int add(@Param("workspaceId") String workspaceId, @Param("projectId") String projectId,
            @Param("ids") Collection<String> ids, @Param("actor") String actor);

    @Delete("""
        <script>
        delete from office_project_team where project_id = #{projectId} and team_id in
        <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    int remove(@Param("projectId") String projectId, @Param("ids") Collection<String> ids);
}
