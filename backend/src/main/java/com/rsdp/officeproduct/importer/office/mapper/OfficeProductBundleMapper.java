package com.rsdp.officeproduct.importer.office.mapper;

import org.apache.ibatis.annotations.*;

import java.util.List;
import com.rsdp.officeproduct.importer.office.entity.OfficeProductBundleRender;

@Mapper
public interface OfficeProductBundleMapper {
    record Row(String bundleId, String userId, String name, int revision, String itemsJson) {}
    record FavoriteRow(String bundleId, String scope, String projectId) {}

    @Select("""
        SELECT bundle_id, user_id, name, revision, items_json::text AS items_json
        FROM office_product_bundle WHERE user_id=#{userId} ORDER BY updated_at DESC, bundle_id
        """)
    List<Row> list(@Param("userId") String userId);

    @Select("SELECT pg_advisory_xact_lock(hashtextextended('office-product-bundles:' || #{userId}, 0))::text")
    String lockCreation(@Param("userId") String userId);

    @Select("SELECT count(*) FROM office_product_bundle WHERE user_id=#{userId}")
    long countForUser(@Param("userId") String userId);

    @Select("""
        SELECT bundle_id, user_id, name, revision, items_json::text AS items_json
        FROM office_product_bundle WHERE bundle_id=#{bundleId} AND user_id=#{userId}
        """)
    Row findById(@Param("bundleId") String bundleId, @Param("userId") String userId);

    @Select("""
        SELECT bundle_id, scope, project_id FROM office_product_bundle_favorite
        WHERE user_id=#{userId} ORDER BY created_at DESC, bundle_id
        """)
    List<FavoriteRow> listFavorites(@Param("userId") String userId);

    @Insert("""
        INSERT INTO office_product_bundle_favorite(bundle_id, user_id, scope, project_id, created_at)
        VALUES(#{bundleId}, #{userId}, #{scope}, #{projectId}, now()) ON CONFLICT DO NOTHING
        """)
    int addFavorite(@Param("bundleId") String bundleId, @Param("userId") String userId,
                    @Param("scope") String scope, @Param("projectId") String projectId);

    @Delete("""
        DELETE FROM office_product_bundle_favorite
        WHERE bundle_id=#{bundleId} AND user_id=#{userId} AND scope=#{scope} AND project_id=#{projectId}
        """)
    int removeFavorite(@Param("bundleId") String bundleId, @Param("userId") String userId,
                       @Param("scope") String scope, @Param("projectId") String projectId);

    @Select("""
        SELECT folder_id FROM office_product_bundle_favorite_folder
        WHERE bundle_id=#{bundleId} AND user_id=#{userId} ORDER BY folder_id
        """)
    List<String> listFavoriteFolderIds(@Param("bundleId") String bundleId, @Param("userId") String userId);

    @Delete("DELETE FROM office_product_bundle_favorite_folder WHERE bundle_id=#{bundleId} AND user_id=#{userId}")
    int deleteFavoriteFolders(@Param("bundleId") String bundleId, @Param("userId") String userId);

    @Insert("""
        INSERT INTO office_product_bundle_favorite_folder(bundle_id, user_id, folder_id, created_at)
        VALUES(#{bundleId}, #{userId}, #{folderId}, now()) ON CONFLICT DO NOTHING
        """)
    int addFavoriteFolder(@Param("bundleId") String bundleId, @Param("userId") String userId, @Param("folderId") String folderId);

    @Insert("""
        INSERT INTO office_product_bundle(bundle_id, user_id, name, items_json, revision, updated_at)
        VALUES(#{bundleId}, #{userId}, #{name}, CAST(#{itemsJson} AS jsonb), 1, now()) ON CONFLICT DO NOTHING
        """)
    int create(Row row);

    @Update("""
        UPDATE office_product_bundle SET name=#{name}, items_json=CAST(#{itemsJson} AS jsonb), revision=revision+1, updated_at=now()
        WHERE bundle_id=#{bundleId} AND user_id=#{userId} AND revision=#{revision}
        """)
    int update(Row row);

    @Delete("DELETE FROM office_product_bundle WHERE bundle_id=#{bundleId} AND user_id=#{userId} AND revision=#{revision}")
    int delete(@Param("bundleId") String bundleId, @Param("userId") String userId, @Param("revision") int revision);

    @Select("""
        SELECT render_id, bundle_id, user_id, client_change_id, content_hash, items_hash, bundle_revision, status,
               prompt, instructions, style, angle, lighting, model, provider_base_url, provider_task_id, provider_request_id,
               image_url, provider_image_url, next_download_at, state_version, manifest_json::text AS manifest_json, error_message, created_at, updated_at
        FROM office_product_bundle_render WHERE bundle_id=#{bundleId} AND user_id=#{userId}
        """)
    OfficeProductBundleRender findRender(@Param("bundleId") String bundleId, @Param("userId") String userId);

    @Insert("""
        INSERT INTO office_product_bundle_render(
            render_id, bundle_id, user_id, client_change_id, content_hash, items_hash, bundle_revision, status,
            instructions, style, angle, lighting, model, provider_base_url, created_at, updated_at)
        VALUES(#{renderId}, #{bundleId}, #{userId}, #{clientChangeId}, #{contentHash}, #{itemsHash}, #{bundleRevision}, 'PREPARING',
            #{instructions}, #{style}, #{angle}, #{lighting}, #{model}, #{providerBaseUrl}, now(), now())
        ON CONFLICT (bundle_id, user_id) DO UPDATE SET
            render_id=EXCLUDED.render_id, client_change_id=EXCLUDED.client_change_id,
            content_hash=EXCLUDED.content_hash, items_hash=EXCLUDED.items_hash, bundle_revision=EXCLUDED.bundle_revision,
            status='PREPARING', prompt=NULL, instructions=EXCLUDED.instructions, style=EXCLUDED.style, angle=EXCLUDED.angle,
            lighting=EXCLUDED.lighting, model=EXCLUDED.model, provider_base_url=EXCLUDED.provider_base_url,
            provider_task_id=NULL, provider_request_id=NULL, image_url=NULL, provider_image_url=NULL,
            next_download_at=NULL, state_version=0, manifest_json=NULL,
            error_message=NULL, created_at=now(), updated_at=now()
        WHERE office_product_bundle_render.status NOT IN ('PREPARING','SUBMITTING','PENDING','RUNNING','POLLING','DOWNLOAD_PENDING','DOWNLOADING')
        """)
    int reserveRender(OfficeProductBundleRender render);

    @Update("""
        WITH current_bundle AS MATERIALIZED (
            SELECT bundle_id FROM office_product_bundle
            WHERE bundle_id=#{bundleId} AND user_id=#{userId} AND revision=#{bundleRevision} FOR UPDATE
        )
        UPDATE office_product_bundle_render r SET status='SUBMITTING', prompt=#{prompt},
            manifest_json=CAST(#{manifestJson} AS jsonb), state_version=r.state_version+1, updated_at=now()
        FROM current_bundle
        WHERE r.bundle_id=current_bundle.bundle_id AND r.user_id=#{userId} AND r.render_id=#{renderId}
          AND r.status='PREPARING' AND r.state_version=#{stateVersion}
        """)
    int markSubmitting(OfficeProductBundleRender render);

    @Update("""
        UPDATE office_product_bundle_render SET status=#{render.status}, prompt=#{render.prompt},
            provider_task_id=#{render.providerTaskId}, provider_request_id=#{render.providerRequestId},
            image_url=#{render.imageUrl}, provider_image_url=#{render.providerImageUrl}, next_download_at=#{render.nextDownloadAt},
            manifest_json=CAST(#{render.manifestJson} AS jsonb), error_message=#{render.errorMessage},
            state_version=state_version+1, updated_at=now()
        WHERE bundle_id=#{render.bundleId} AND user_id=#{render.userId} AND render_id=#{render.renderId}
          AND status=#{expectedStatus} AND state_version=#{render.stateVersion}
        """)
    int updateRender(@Param("render") OfficeProductBundleRender render, @Param("expectedStatus") String expectedStatus);

    @Update("""
        UPDATE office_product_bundle_render SET status='EMPTY', image_url=NULL, provider_image_url=NULL, next_download_at=NULL,
            error_message=NULL, state_version=state_version+1, updated_at=now()
        WHERE bundle_id=#{bundleId} AND user_id=#{userId}
          AND status NOT IN ('PREPARING','SUBMITTING','PENDING','RUNNING','POLLING','DOWNLOAD_PENDING','DOWNLOADING')
        """)
    int clearRender(@Param("bundleId") String bundleId, @Param("userId") String userId);
}
