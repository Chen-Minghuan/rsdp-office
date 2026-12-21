package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpaceCategory;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface OfficeDesignFloorMapper extends BaseMapper<OfficeDesignFloor> {

    @Select("""
        SELECT r.name, r.generation, r.available, NULL::varchar AS color
        FROM office_space_category_rule r
        WHERE r.project_id = #{projectId}
        """)
    List<OfficeSpaceCategory> listSpaceCategoryRules(@Param("projectId") String projectId);

    @Select("""
        SELECT r.name, r.generation, r.available, NULL::varchar AS color
        FROM office_design_floor f JOIN office_space_category_rule r ON r.project_id = f.project_id
        WHERE f.floor_id = #{floorId}
        """)
    List<OfficeSpaceCategory> spaceCategoryRulesForFloor(@Param("floorId") String floorId);

    @Select("""
        SELECT DISTINCT category.name, category.generation, true AS available, category.color
        FROM office_design_floor f
        CROSS JOIN LATERAL (
            SELECT objects_json FROM office_canvas WHERE project_id = f.floor_id
            ORDER BY created_at DESC, canvas_id DESC LIMIT 1
        ) canvas
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(canvas.objects_json) = 'array' THEN canvas.objects_json ELSE '[]'::jsonb END
        ) zone
        CROSS JOIN LATERAL (
            SELECT substring(zone->>'displayCategory' FROM 8) AS name,
                zone->>'displayCategoryGeneration' AS generation, zone->>'displayCategoryColor' AS color
            WHERE zone->>'displayCategory' LIKE 'CUSTOM:%'
            UNION ALL
            SELECT btrim(zone->>'spaceCategory'), nullif(zone->>'spaceCategoryGeneration', ''), NULL::varchar
            WHERE nullif(btrim(zone->>'displayCategory'), '') IS NULL
                AND char_length(btrim(zone->>'spaceCategory')) BETWEEN 1 AND 40
                AND zone->>'spaceCategory' !~ '[[:cntrl:]]'
        ) category
        WHERE f.project_id = #{projectId} AND zone->>'kind' = 'zone'
        ORDER BY category.name, category.generation, category.color
        """)
    List<OfficeSpaceCategory> listUsedSpaceCategories(@Param("projectId") String projectId);

    @Insert("""
        INSERT INTO office_space_category_rule (project_id, name, generation, available)
        VALUES (#{projectId}, #{name}, NULL, true)
        ON CONFLICT (project_id, name) DO UPDATE SET available = true
        """)
    int activateSpaceCategory(@Param("projectId") String projectId, @Param("name") String name);

    @Insert("""
        INSERT INTO office_space_category_rule (project_id, name, generation, available)
        VALUES (#{projectId}, #{name}, #{generation}, false)
        ON CONFLICT (project_id, name) DO UPDATE SET generation = EXCLUDED.generation, available = false
        WHERE office_space_category_rule.available
        """)
    int archiveSpaceCategory(@Param("projectId") String projectId, @Param("name") String name,
                             @Param("generation") String generation);

    @Select("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM office_design_floor WHERE project_id = #{projectId}")
    int nextSortOrder(@Param("projectId") String projectId);

    @Select("SELECT floor_id FROM office_design_floor WHERE floor_id = #{floorId} FOR KEY SHARE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    String lockForUse(@Param("floorId") String floorId);

    @Select("SELECT floor_id FROM office_design_floor WHERE floor_id = #{floorId} FOR UPDATE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    String lockForDeletion(@Param("floorId") String floorId);

    /** 只写名称列：与参考图等其它列的并发保存互不覆盖。 */
    @Update("""
        UPDATE office_design_floor
        SET name = #{name},
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
        """)
    int updateName(@Param("floorId") String floorId,
                   @Param("name") String name,
                   @Param("updatedAt") LocalDateTime updatedAt);

    /** 只写参考图列：与改名等其它列的并发保存互不覆盖。 */
    @Update("""
        UPDATE office_design_floor
        SET reference_images = #{referenceImages},
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
        """)
    int updateReferenceImages(@Param("floorId") String floorId,
                              @Param("referenceImages") String referenceImages,
                              @Param("updatedAt") LocalDateTime updatedAt);

    /** 只写楼层空间模式列，避免整行更新覆盖并发保存的其它列。 */
    @Update("""
        UPDATE office_design_floor
        SET space_mode = #{spaceMode},
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
        """)
    int updateSpaceMode(@Param("floorId") String floorId,
                        @Param("spaceMode") String spaceMode,
                        @Param("updatedAt") LocalDateTime updatedAt);
}
