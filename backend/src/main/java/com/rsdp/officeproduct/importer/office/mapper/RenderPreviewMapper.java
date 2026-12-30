package com.rsdp.officeproduct.importer.office.mapper;

import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface RenderPreviewMapper {
    @Insert("""
        INSERT INTO office_render_preview
        (preview_id, project_id, zone_id, zone_name, canvas_revision, purpose, confirmation_id, model, style, view, instructions,
         status, client_change_id, content_hash, snapshot_json, prompt, provider_base_url, reference_url, created_at, updated_at)
        VALUES (#{previewId}, #{projectId}, #{zoneId}, #{zoneName}, #{canvasRevision}, #{purpose}, #{confirmationId}, #{model}, #{style}, #{view}, #{instructions},
         #{status}, #{clientChangeId}, #{contentHash}, CAST(#{snapshotJson} AS jsonb), #{prompt}, #{providerBaseUrl}, #{referenceUrl}, #{createdAt}, #{updatedAt})
        """)
    int insert(RenderPreview preview);

    @Update("""
        UPDATE office_render_preview SET status=#{status}, image_url=#{imageUrl}, error_message=#{errorMessage},
        provider_task_id=#{providerTaskId}, provider_request_id=#{providerRequestId},
        provider_image_url=#{providerImageUrl}, download_attempts=#{downloadAttempts}, next_download_at=#{nextDownloadAt},
        download_lease_until=#{downloadLeaseUntil}, download_token=#{downloadToken},
        snapshot_json=CAST(#{snapshotJson} AS jsonb), updated_at=#{updatedAt}
        WHERE preview_id=#{previewId} AND project_id=#{projectId}
        """)
    int update(RenderPreview preview);

    @Update("UPDATE office_render_preview SET snapshot_json=CAST(#{snapshotJson} AS jsonb), updated_at=#{updatedAt} WHERE preview_id=#{previewId} AND project_id=#{projectId}")
    int updateSnapshot(RenderPreview preview);

    @Update("""
        UPDATE office_render_preview SET prompt=#{prompt}, reference_url=#{referenceUrl},
            snapshot_json=CAST(#{snapshotJson} AS jsonb), updated_at=#{updatedAt}
        WHERE preview_id=#{previewId} AND project_id=#{projectId} AND status='SUBMITTING' AND prompt=''
        """)
    int finishPreparation(RenderPreview preview);

    @Select("""
        SELECT project_id, preview_id FROM office_render_preview
        WHERE status IN ('PENDING','RUNNING','POLLING','SUBMITTING','DOWNLOAD_PENDING','DOWNLOADING')
          AND snapshot_json #>> '{renderProductReferences,decorWorkflow}' = 'v1'
          AND CASE status
            WHEN 'SUBMITTING' THEN (snapshot_json #>> '{renderProductReferences,generationTiming,deadlineAt}')::numeric <= #{now}
            WHEN 'POLLING' THEN updated_at <= CAST(#{localNow} AS timestamp) - interval '2 minutes'
            WHEN 'DOWNLOAD_PENDING' THEN next_download_at IS NULL OR next_download_at <= #{localNow}
            WHEN 'DOWNLOADING' THEN download_lease_until IS NULL OR download_lease_until <= #{localNow}
            ELSE updated_at <= CAST(#{localNow} AS timestamp) - interval '3 seconds' END
        ORDER BY updated_at, preview_id LIMIT 24
        """)
    List<RenderPreview> dueDecor(@Param("now") long now, @Param("localNow") java.time.LocalDateTime localNow);

    @Select("SELECT *, snapshot_json::text AS snapshot_json FROM office_render_preview WHERE preview_id=#{previewId}")
    RenderPreview byId(@Param("previewId") String previewId);

    @Select("SELECT *, snapshot_json::text AS snapshot_json FROM office_render_preview WHERE project_id=#{projectId} AND preview_id=#{previewId}")
    RenderPreview findByFloorAndId(@Param("projectId") String projectId, @Param("previewId") String previewId);

    @Select("SELECT *, snapshot_json::text AS snapshot_json FROM office_render_preview WHERE project_id=#{projectId} AND client_change_id=#{changeId}")
    RenderPreview byChange(@Param("projectId") String projectId, @Param("changeId") String changeId);

    @Select("SELECT *, snapshot_json::text AS snapshot_json FROM office_render_preview WHERE project_id=#{projectId} AND preview_id=#{previewId} FOR UPDATE")
    RenderPreview lock(@Param("projectId") String projectId, @Param("previewId") String previewId);

    @Select("SELECT *, snapshot_json::text AS snapshot_json FROM office_render_preview WHERE project_id=#{projectId} AND zone_id=#{zoneId} ORDER BY created_at DESC, preview_id DESC LIMIT 30")
    List<RenderPreview> list(@Param("projectId") String projectId, @Param("zoneId") String zoneId);

    /** 删除楼层时清理该楼层（project_id 存楼层 ID）的全部效果图记录。 */
    @Delete("DELETE FROM office_render_preview WHERE project_id=#{projectId}")
    int deleteByProject(@Param("projectId") String projectId);
}
