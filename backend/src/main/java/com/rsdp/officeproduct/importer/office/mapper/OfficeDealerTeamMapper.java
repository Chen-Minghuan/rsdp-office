package com.rsdp.officeproduct.importer.office.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface OfficeDealerTeamMapper {
    record TeamRow(String teamId, String name, String leaderUserId, int version, String userId, String username,
                   String displayName, String status) {}

    /** 以本人是否在组内限定小组，返回该组完整花名册，避免逐组查人。 */
    @Select("""
        <script>
        select t.team_id, t.name, t.leader_user_id, t.version, u.user_id, u.username, u.display_name, u.status
        from office_dealer_team t
        join office_dealer_team_member m on m.team_id = t.team_id and m.workspace_id = t.workspace_id
        join office_user u on u.user_id = m.user_id and u.workspace_id = t.workspace_id
        where t.workspace_id = #{workspaceId}
        <if test="teamId != null">and t.team_id = #{teamId}</if>
        <if test="viewerId != null">
            and exists (select 1 from office_dealer_team_member mine
                        where mine.team_id = t.team_id and mine.user_id = #{viewerId})
        </if>
        order by t.created_at, t.team_id, (u.user_id = t.leader_user_id) desc, u.username, u.user_id
        </script>
        """)
    List<TeamRow> listRows(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId,
                           @Param("viewerId") String viewerId);

    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select("""
        select version from office_dealer_team
        where workspace_id = #{workspaceId} and team_id = #{teamId} for update
        """)
    Integer lockVersion(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId);

    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select("""
        <script>
        select user_id from office_user
        where workspace_id = #{workspaceId} and role = 'USER' and not is_system_admin and status = 'active'
          and (source is null or source = 'DEALER_STAFF')
          and user_id in
          <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        order by user_id for share
        </script>
        """)
    List<String> lockActiveEmployees(@Param("workspaceId") String workspaceId, @Param("ids") List<String> ids);

    @Insert("""
        insert into office_dealer_team(team_id, workspace_id, name, leader_user_id, version, created_at, updated_at)
        values (#{teamId}, #{workspaceId}, #{name}, #{leaderId}, 1, now(), now())
        """)
    int insertTeam(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId,
                   @Param("name") String name, @Param("leaderId") String leaderId);

    @Update("""
        update office_dealer_team
        set name = #{name}, leader_user_id = #{leaderId}, version = version + 1, updated_at = now()
        where workspace_id = #{workspaceId} and team_id = #{teamId} and version = #{version}
        """)
    int updateTeam(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId,
                   @Param("name") String name, @Param("leaderId") String leaderId, @Param("version") int version);

    @Insert("""
        <script>
        insert into office_dealer_team_member(team_id, workspace_id, user_id, created_at) values
        <foreach collection="ids" item="id" separator=",">(#{teamId}, #{workspaceId}, #{id}, now())</foreach>
        on conflict (team_id, user_id) do nothing
        </script>
        """)
    int addMembers(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId,
                   @Param("ids") List<String> ids);

    @Delete("""
        <script>
        delete from office_dealer_team_member where workspace_id = #{workspaceId} and team_id = #{teamId}
          and user_id not in
          <foreach collection="ids" item="id" open="(" separator="," close=")">#{id}</foreach>
        </script>
        """)
    int removeOthers(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId,
                     @Param("ids") List<String> ids);

    @Delete("""
        delete from office_dealer_team
        where workspace_id = #{workspaceId} and team_id = #{teamId} and version = #{version}
        """)
    int deleteTeam(@Param("workspaceId") String workspaceId, @Param("teamId") String teamId, @Param("version") int version);
}
