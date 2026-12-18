package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import java.util.List;

@Mapper
public interface OfficeCanvasMapper extends BaseMapper<OfficeCanvas> {
    @Select("SELECT scheme_token FROM office_canvas WHERE project_id=#{floorId} ORDER BY created_at DESC, canvas_id DESC LIMIT 1")
    String selectLatestSchemeToken(@Param("floorId") String floorId);

    @Select("""
        SELECT zone::text
        FROM office_canvas c
        CROSS JOIN LATERAL jsonb_array_elements(
            CASE WHEN jsonb_typeof(c.objects_json) = 'array' THEN c.objects_json ELSE '[]'::jsonb END
        ) zone
        WHERE c.project_id = #{floorId} AND zone->>'kind' = 'zone' AND zone->>'id' = #{zoneId}
        ORDER BY c.created_at DESC, c.canvas_id DESC
        LIMIT 1
        """)
    String selectLastSavedZone(@Param("floorId") String floorId, @Param("zoneId") String zoneId);

    record HistoricalSelection(String id, String zoneId, String variantId) {}

    /** 购物车行拆分后 ID 会变，历史选品仍用楼层、家具、空间和规格识别。 */
    @Select("""
        SELECT binding->>'id' AS id, binding->>'zoneId' AS zone_id, binding->>'productId' AS variant_id
        FROM jsonb_array_elements(CAST(#{bindings} AS jsonb)) binding
        WHERE EXISTS (
            SELECT 1 FROM office_canvas c
            WHERE c.project_id = #{floorId} AND c.objects_json @> jsonb_build_array(binding)
              AND EXISTS (
                SELECT 1 FROM jsonb_array_elements(
                    CASE WHEN jsonb_typeof(c.objects_json) = 'array' THEN c.objects_json ELSE '[]'::jsonb END
                ) item
                WHERE item @> binding AND btrim(item->'productSelection'->>'cartLineId') <> ''
              )
        )
        """)
    List<HistoricalSelection> selectHistoricallySelectedFurniture(@Param("floorId") String floorId, @Param("bindings") String bindings);

    @Delete("DELETE FROM office_room_scheme WHERE floor_id=#{floorId}")
    void deleteRoomSchemes(@Param("floorId") String floorId);

    @Update("UPDATE office_proposal_confirmation SET retired=true WHERE floor_id=#{floorId} AND NOT retired")
    void retireProposalConfirmations(@Param("floorId") String floorId);

    /**
     * 每个楼层的最新一条画布（office_canvas.project_id 存楼层 ID），仅取列表统计所需字段。
     */
    @Select("""
        <script>
        SELECT DISTINCT ON (project_id) project_id, objects_json::text AS objects_json
        FROM office_canvas
        WHERE project_id IN
        <foreach collection="floorIds" item="floorId" open="(" separator="," close=")">#{floorId}</foreach>
        ORDER BY project_id, created_at DESC, canvas_id DESC
        </script>
        """)
    List<OfficeCanvas> selectLatestByFloorIds(@Param("floorIds") List<String> floorIds);

    /** 楼层最新一条完整画布，供改名传播等需要保留图纸引用、模式和版本的写路径使用。 */
    @Select("""
        SELECT canvas_id, project_id, revision, scheme_token, mode, design_zone_id,
               objects_json::text AS objects_json, files_json::text AS files_json,
               blank, created_at
        FROM office_canvas
        WHERE project_id = #{floorId}
        ORDER BY created_at DESC, canvas_id DESC
        LIMIT 1
        """)
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    OfficeCanvas selectLatestFullByFloor(@Param("floorId") String floorId);

    /** Latest correction per unique label on this exact raster, including older saved analyses. */
    @Select("""
        SELECT DISTINCT ON (regexp_replace(z->>'name', '[[:space:]]', '', 'g'))
          c.project_id, c.revision, jsonb_build_array(z)::text AS objects_json
        FROM office_canvas c
        CROSS JOIN LATERAL jsonb_array_elements(c.objects_json) z
        JOIN floor_plan_analysis a ON a.analysis_id = z->>'sourceAnalysisId' AND a.project_id = c.project_id
        JOIN floor_plan_scene_revision r ON r.analysis_id = a.analysis_id
          AND r.analysis_revision = CASE WHEN z->>'sourceAnalysisRevision' ~ '^[0-9]{1,6}$'
            THEN (z->>'sourceAnalysisRevision')::integer ELSE 1 END
        WHERE c.project_id = #{projectId} AND r.raw_result->>'imageSha256' = #{imageSha256}
          AND z->>'kind' = 'zone' AND z->>'geometrySource' = 'manual_geometry'
          AND (SELECT count(*) FROM jsonb_array_elements(c.objects_json) other
            WHERE other->>'kind' = 'zone' AND regexp_replace(other->>'name', '[[:space:]]', '', 'g')
              = regexp_replace(z->>'name', '[[:space:]]', '', 'g')) = 1
        ORDER BY regexp_replace(z->>'name', '[[:space:]]', '', 'g'), c.created_at DESC, c.canvas_id DESC
        """)
    List<OfficeCanvas> selectCorrectionSnapshots(@Param("projectId") String projectId, @Param("imageSha256") String imageSha256);
}
