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

    @Update("""
        UPDATE office_project_space
        SET functional_zone = #{replacement},
            updated_at = now()
        WHERE project_id = #{projectId} AND functional_zone = #{category}
        """)
    int replaceSpaceFunctionalZone(@Param("projectId") String projectId,
                                   @Param("category") String category,
                                   @Param("replacement") String replacement);

    @Update("""
        UPDATE office_space_category_rule
        SET name = #{newName}
        WHERE project_id = #{projectId} AND name = #{oldName}
        """)
    int renameSpaceCategoryRule(@Param("projectId") String projectId,
                                @Param("oldName") String oldName,
                                @Param("newName") String newName);

    @Update("""
        UPDATE floor_plan_room r
        SET functional_zone = #{newCode}
        WHERE r.functional_zone = #{oldCode}
          AND EXISTS (
              SELECT 1 FROM floor_plan_analysis a
              JOIN office_design_floor f ON f.floor_id = a.project_id
              WHERE a.analysis_id = r.analysis_id AND f.project_id = #{projectId}
          )
        """)
    int renameFloorPlanRoomFunctionalZone(@Param("projectId") String projectId,
                                         @Param("oldCode") String oldCode,
                                         @Param("newCode") String newCode);

    @Insert("""
        INSERT INTO office_canvas (project_id, revision, scheme_token, mode, design_zone_id, objects_json, files_json, blank, created_at)
        SELECT c.project_id, coalesce(c.revision, 1) + 1, #{schemeToken}, c.mode, c.design_zone_id,
            jsonb_agg(CASE WHEN z.matched THEN
                (z.elem - 'spaceCategory' - 'spaceCategoryGeneration' - 'displayCategoryGeneration')
                    || jsonb_strip_nulls(jsonb_build_object('displayCategory', cast(#{newCode} as text),
                                                           'displayCategoryGeneration', cast(#{generation} as text)))
                ELSE z.elem END ORDER BY z.ord),
            c.files_json, c.blank, greatest(clock_timestamp()::timestamp, c.created_at + interval '1 microsecond')
        FROM office_canvas c
        CROSS JOIN LATERAL (
            SELECT elem, ord, elem->>'kind' = 'zone' AND (
                (elem->>'displayCategory' = #{oldCode}
                    AND (elem->>'displayCategoryGeneration') IS NOT DISTINCT FROM cast(#{generation} as text))
                OR (nullif(btrim(elem->>'displayCategory'), '') IS NULL
                    AND btrim(elem->>'spaceCategory') = #{oldName}
                    AND nullif(elem->>'spaceCategoryGeneration', '') IS NOT DISTINCT FROM cast(#{generation} as text))
            ) AS matched
            FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(c.objects_json) = 'array' THEN c.objects_json ELSE '[]'::jsonb END
            ) WITH ORDINALITY AS t(elem, ord)
        ) z
        WHERE c.canvas_id IN (
            SELECT DISTINCT ON (f.floor_id) oc.canvas_id
            FROM office_design_floor f JOIN office_canvas oc ON oc.project_id = f.floor_id
            WHERE f.project_id = #{projectId}
            ORDER BY f.floor_id, oc.created_at DESC, oc.canvas_id DESC
        )
        GROUP BY c.canvas_id
        HAVING bool_or(z.matched)
        """)
    int renameSpaceCategoryOnLatestCanvases(@Param("projectId") String projectId,
                                            @Param("oldName") String oldName,
                                            @Param("oldCode") String oldCode,
                                            @Param("newCode") String newCode,
                                            @Param("generation") String generation,
                                            @Param("schemeToken") String schemeToken);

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
