package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;

@Mapper
public interface OfficeDesignProjectMapper extends BaseMapper<OfficeDesignProject> {
    /** 主号接手或交出项目时恢复跟随，递增版本使交接前打开的表单失效。 */
    @Update("""
        UPDATE office_design_project p
        SET pricing_coefficient = NULL, pricing_version = p.pricing_version + 1, updated_at = now()
        FROM office_workspace w
        WHERE p.project_id = #{projectId} AND w.workspace_id = p.workspace_id
          AND w.workspace_type = 'DEALER' AND w.owner_user_id IN (#{previousLeader}, #{nextLeader})
        """)
    int followRegionOnOwnerHandoff(@Param("projectId") String projectId, @Param("previousLeader") String previousLeader,
                                   @Param("nextLeader") String nextLeader);

    @Select("SELECT * FROM office_design_project WHERE project_id = #{projectId} FOR UPDATE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    OfficeDesignProject selectByIdForUpdate(@Param("projectId") String projectId);

    @Update("""
        UPDATE office_design_project SET status = #{status}, updated_at = #{updatedAt}
        WHERE project_id = #{projectId} AND status IS DISTINCT FROM #{status}
        """)
    int updateStatus(@Param("projectId") String projectId, @Param("status") String status,
                     @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_design_project
        SET customer_requirements = #{customerRequirements},
            requirements_revision = requirements_revision + 1,
            updated_at = #{updatedAt}
        WHERE project_id = #{projectId}
        """)
    int updateRequirements(@Param("projectId") String projectId,
                           @Param("customerRequirements") String customerRequirements,
                           @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_design_project
        SET requirements_revision = requirements_revision + 1,
            updated_at = #{updatedAt}
        WHERE project_id = #{projectId}
        """)
    int incrementRequirementsRevision(@Param("projectId") String projectId,
                                      @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_design_project
        SET requirements_summary = CAST(#{summaryJson} AS jsonb),
            requirements_summary_revision = #{requirementsRevision},
            requirements_summary_model = #{model},
            requirements_summary_prompt_version = #{promptVersion},
            requirements_summary_generated_at = #{generatedAt}
        WHERE project_id = #{projectId}
          AND requirements_revision = #{requirementsRevision}
        """)
    int saveRequirementsSummary(@Param("projectId") String projectId,
                                @Param("requirementsRevision") int requirementsRevision,
                                @Param("summaryJson") String summaryJson,
                                @Param("model") String model,
                                @Param("promptVersion") String promptVersion,
                                @Param("generatedAt") LocalDateTime generatedAt);

    @Update("""
        UPDATE office_design_project
        SET space_structure_revision = COALESCE(space_structure_revision, 0) + 1,
            updated_at = #{updatedAt}
        WHERE project_id = #{projectId}
        """)
    int bumpSpaceStructureRevision(@Param("projectId") String projectId,
                                   @Param("updatedAt") LocalDateTime updatedAt);

    @Select("SELECT space_structure_revision FROM office_design_project WHERE project_id = #{projectId}")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    Integer readSpaceStructureRevision(@Param("projectId") String projectId);

    @Update("""
        UPDATE office_design_project SET name = #{name}, updated_at = #{updatedAt}
        WHERE project_id = #{projectId}
        """)
    int updateName(@Param("projectId") String projectId, @Param("name") String name,
                   @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_design_project
        SET decision_answers = CAST(#{answersJson} AS jsonb),
            customer_requirements = #{customerRequirements},
            requirements_revision = requirements_revision + 1,
            updated_at = #{updatedAt}
        WHERE project_id = #{projectId} AND requirements_revision = #{expectedRevision}
        """)
    int saveDecisionAnswers(@Param("projectId") String projectId,
                            @Param("expectedRevision") int expectedRevision,
                            @Param("answersJson") String answersJson,
                            @Param("customerRequirements") String customerRequirements,
                            @Param("updatedAt") LocalDateTime updatedAt);
}
