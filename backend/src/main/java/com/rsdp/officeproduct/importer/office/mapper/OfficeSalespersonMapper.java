package com.rsdp.officeproduct.importer.office.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface OfficeSalespersonMapper {

    record Assignment(String salespersonId, String workspaceId) {}

    @Select("select salesperson_id, workspace_id from office_dealer_salesperson order by salesperson_id, workspace_id")
    List<Assignment> listAssignments();

    @Insert("""
        insert into office_dealer_salesperson(workspace_id, salesperson_id) values (#{workspaceId}, #{salespersonId})
        on conflict do nothing
        """)
    int grant(Assignment assignment);

    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    @Select("""
        select salesperson_id from office_dealer_salesperson
        where workspace_id = #{workspaceId} and salesperson_id = #{salespersonId} for update
        """)
    String lockAssignment(Assignment assignment);

    @Select("""
        select p.project_id from office_design_project p join office_project_member m on m.project_id = p.project_id
        where p.workspace_id = #{workspaceId} and m.user_id = #{salespersonId}
        order by p.project_id
        """)
    List<String> assignedProjectIds(Assignment assignment);

    @Delete("delete from office_dealer_salesperson where workspace_id = #{workspaceId} and salesperson_id = #{salespersonId}")
    int revoke(Assignment assignment);
}
