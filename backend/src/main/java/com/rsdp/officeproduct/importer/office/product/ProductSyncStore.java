package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;

/** Product-only transaction boundary; never calls normal save/outbox or project services. */
@Service
@RequiredArgsConstructor
public class ProductSyncStore {
    private final JdbcTemplate jdbc;
    private final ProductSyncProperties config;
    private final LocalProductService products;

    String requireLocalActor() {
        return jdbc.query("""
            select u.user_id from office_user u join office_workspace w on w.workspace_id = u.workspace_id
            where u.username = ? and u.workspace_id = ? and u.status = 'active'
              and not u.is_system_admin and (u.role in ('DEALER', 'DATA_ENTRY')
                or (u.role = 'USER' and w.workspace_type = 'FACTORY' and u.product_entry_enabled
                    and upper(u.source) is distinct from 'FACTORY_SALES'))
            """, (r, i) -> r.getString(1), config.getLocalUsername(), config.getWorkspaceId())
            .stream().findFirst().orElseThrow(() -> new ProductSyncClient.SyncException("LOCAL_ACTOR_UNAVAILABLE"));
    }

    boolean beginRun() {
        requireLocalActor();
        return jdbc.update("""
            insert into office_product_sync_run(source, workspace_id, status, started_at)
            values (?, ?, 'RUNNING', now()) on conflict (source, workspace_id) do update
            set status = 'RUNNING', started_at = now()
            where office_product_sync_run.next_attempt_at <= now()
            """, config.getSource(), config.getWorkspaceId()) == 1;
    }

    void finishRun(boolean failed, String code) {
        jdbc.update("""
            update office_product_sync_run set status = ?, finished_at = now(), error_code = ?,
                last_success_at = case when ? then last_success_at else now() end,
                next_attempt_at = case when ? then now() + make_interval(secs => least(900,
                    60 * (1 << least(consecutive_failures, 4)))) else now() end,
                consecutive_failures = case when ? then consecutive_failures + 1 else 0 end
            where source = ? and workspace_id = ?
            """, failed ? "FAILED" : code == null ? "OK" : "PARTIAL", code, failed || code != null, failed, failed, config.getSource(), config.getWorkspaceId());
    }

    boolean needsSync(String id, int revision) {
        if (id == null || id.isBlank() || id.length() > 64 || revision < 1) {
            throw new ProductSyncClient.SyncException("INVALID_SOURCE_PRODUCT");
        }
        var states = jdbc.query("""
            select deleted_at is not null, source_revision <> ? and next_attempt_at <= now()
            from office_product_sync_state
            where source = ? and workspace_id = ? and product_id = ?
            """, (r, i) -> new SyncState(r.getBoolean(1), r.getBoolean(2)),
            revision, config.getSource(), config.getWorkspaceId(), id);
        return states.isEmpty() || (!states.getFirst().deleted() && states.getFirst().changed());
    }

    private record SyncState(boolean deleted, boolean changed) {}

    @Transactional
    public void apply(ProductSyncClient.Snapshot snapshot) {
        Input input = validate(snapshot);
        String workspace = config.getWorkspaceId();
        products.lockWorkspace(workspace);
        // 墓碑在锁内复查：删除与同步并发时，已删除的商品不会再被插回来。
        if (tombstoned(workspace, input.id())) return;
        String actor = requireLocalActor();
        String sourceId = input.id();
        var links = jdbc.query("""
            select local_product_id from office_product_sync_state
            where source = ? and workspace_id = ? and product_id = ? and local_product_id is not null
            """, (r, i) -> r.getString(1), config.getSource(), workspace, sourceId);
        boolean linked = !links.isEmpty();
        String productId = linked ? links.getFirst() : sourceId;
        var variantIds = linked ? linkedIds("local_variant_ids", sourceId) : Map.<String, String>of();
        var imageIds = linked ? linkedIds("local_image_ids", sourceId) : Map.<String, String>of();
        var current = jdbc.query("""
            select p.workspace_id, s.source_revision, p.revision,
                p.revision = s.local_revision and p.updated_at = s.local_updated_at as unchanged
            from office_product p left join office_product_sync_state s
                on s.source = ? and s.workspace_id = p.workspace_id and s.product_id = ?
            where p.product_id = ? for update of p
            """, (r, i) -> new Current(r.getString(1), r.getInt(2), r.getInt(3), r.getBoolean(4)), config.getSource(), sourceId, productId);
        int revision = input.revision();
        if (!current.isEmpty()) {
            var previous = current.get(0);
            if (!workspace.equals(previous.workspace()) || !previous.unchanged()) fail("LOCAL_PRODUCT_CONFLICT");
            if (input.revision() < previous.sourceRevision()) fail("SOURCE_REVISION_REGRESSED");
            if (input.revision() == previous.sourceRevision()) return;
            if (linked) revision = previous.localRevision() + 1;
        } else if (linked) {
            fail("LOCAL_PRODUCT_CONFLICT");
        } else if (jdbc.queryForObject("select count(*) from office_product where workspace_id = ?", Long.class, workspace) >= 5000) {
            fail("LOCAL_PRODUCT_CAPACITY");
        }
        if (products.modelExists(workspace, input.factoryCode(), input.factoryModel(), productId, true)) {
            fail("LOCAL_MODEL_CONFLICT");
        }
        for (var variant : input.variants()) checkOwner("office_product_variant", "variant_id", variantIds.getOrDefault(variant.id(), variant.id()), productId);
        for (var image : snapshot.images()) checkOwner("office_product_image", "image_id", imageIds.getOrDefault(image.id(), image.id()), productId);

        jdbc.update("""
            insert into office_product(product_id, workspace_id, name, category_code, factory_code, factory_model,
                revision, created_by, updated_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
            on conflict(product_id) do update set name = excluded.name, category_code = excluded.category_code,
                factory_code = excluded.factory_code, factory_model = excluded.factory_model,
                revision = excluded.revision, updated_by = excluded.updated_by, updated_at = now()
            """, productId, workspace, input.name(), input.categoryCode(), input.factoryCode(), input.factoryModel(), revision, actor, actor);
        jdbc.update("update office_product_variant set active = false where workspace_id = ? and product_id = ?", workspace, productId);
        int position = 0;
        for (var variant : input.variants()) {
            jdbc.update("""
                insert into office_product_variant(variant_id, workspace_id, product_id, display_name, width_mm,
                    depth_mm, height_mm, size_text, color_text, material_text, reference_price, position, active)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, true) on conflict(variant_id) do update set
                    display_name = excluded.display_name, width_mm = excluded.width_mm, depth_mm = excluded.depth_mm,
                    height_mm = excluded.height_mm, size_text = excluded.size_text, color_text = excluded.color_text,
                    material_text = excluded.material_text, reference_price = excluded.reference_price,
                    position = excluded.position, active = true
                """, variantIds.getOrDefault(variant.id(), variant.id()), workspace, productId, variant.name(), variant.widthMm(), variant.depthMm(),
                variant.heightMm(), variant.sizeText(), variant.color(), variant.material(), variant.referencePrice(), position++);
        }
        jdbc.update("update office_product_image set position = null where workspace_id = ? and product_id = ?", workspace, productId);
        boolean embeddings = jdbc.queryForObject("select to_regclass('office_product_image_embedding') is not null", Boolean.class);
        position = 0;
        for (var image : snapshot.images()) {
            String imageId = imageIds.getOrDefault(image.id(), image.id());
            if (embeddings) jdbc.update("""
                delete from office_product_image_embedding e using office_product_image i
                where e.image_id = i.image_id and i.image_id = ? and i.content is distinct from ?
                """, imageId, image.content());
            jdbc.update("""
                insert into office_product_image(image_id, workspace_id, product_id, media_type, content, position)
                values (?, ?, ?, ?, ?, ?) on conflict(image_id) do update
                set media_type = excluded.media_type, content = excluded.content, position = excluded.position
                """, imageId, workspace, productId, image.mediaType(), image.content(), position++);
        }
        jdbc.update("""
            insert into office_product_sync_state(source, workspace_id, product_id, source_revision,
                local_revision, local_updated_at, status, last_success_at)
            select ?, workspace_id, ?, ?, revision, updated_at, 'SYNCED', now()
            from office_product where product_id = ?
            on conflict(source, workspace_id, product_id) do update set source_revision = excluded.source_revision,
                local_revision = excluded.local_revision, local_updated_at = excluded.local_updated_at,
                status = 'SYNCED', attempts = 0, error_code = null, last_success_at = now(), next_attempt_at = now()
            """, config.getSource(), sourceId, input.revision(), productId);
    }

    private record Current(String workspace, int sourceRevision, int localRevision, boolean unchanged) {}

    private boolean tombstoned(String workspace, String sourceId) {
        return Boolean.TRUE.equals(jdbc.query("""
            select deleted_at is not null from office_product_sync_state
            where source = ? and workspace_id = ? and product_id = ?
            """, (r, i) -> r.getBoolean(1), config.getSource(), workspace, sourceId)
            .stream().findFirst().orElse(null));
    }

    private Map<String, String> linkedIds(String column, String sourceId) {
        // The JSON column is chosen by the two fixed call sites above.
        return jdbc.query("""
            select entry.key, entry.value from office_product_sync_state s
            cross join lateral jsonb_each_text(s.%s) entry
            where s.source = ? and s.workspace_id = ? and s.product_id = ?
            """.formatted(column), rows -> {
                var result = new java.util.HashMap<String, String>();
                while (rows.next()) result.put(rows.getString(1), rows.getString(2));
                return result;
            }, config.getSource(), config.getWorkspaceId(), sourceId);
    }

    private void checkOwner(String table, String key, String id, String product) {
        // Identifiers here are fixed internal constants, never supplied by the source.
        boolean conflict = Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from " + table
            + " where " + key + " = ? and (workspace_id <> ? or product_id <> ?))", Boolean.class,
            id, config.getWorkspaceId(), product));
        if (conflict) fail("LOCAL_CHILD_ID_CONFLICT");
    }

    private Input validate(ProductSyncClient.Snapshot snapshot) {
        if (snapshot == null || snapshot.detail() == null || snapshot.detail().product() == null) fail("INVALID_SOURCE_PRODUCT");
        var detail = snapshot.detail();
        var product = detail.product();
        id(product.id());
        if (product.revision() < 1 || product.factoryCode() == null || snapshot.images() == null || detail.images() == null
            || snapshot.images().size() != detail.images().size()) fail("INVALID_SOURCE_PRODUCT");
        var variants = new HashSet<String>();
        if (detail.variants() == null) fail("INVALID_SOURCE_PRODUCT");
        for (var variant : detail.variants()) {
            // 同步沿用来源目录售价，禁止接受跨系统传入的成本及本地清价指令。
            if (variant == null || variant.factoryPrice() != null
                    || variant.clearFactoryPrice() || variant.clearReferencePrice()) fail("INVALID_SOURCE_PRODUCT");
            id(variant.id());
            if (!variants.add(variant.id())) fail("INVALID_SOURCE_PRODUCT");
        }
        var images = new HashSet<String>();
        for (int i = 0; i < snapshot.images().size(); i++) {
            var image = snapshot.images().get(i);
            if (image == null || detail.images().get(i) == null) fail("INVALID_SOURCE_PRODUCT");
            id(image.id());
            if (!images.add(image.id()) || !image.id().equals(detail.images().get(i).id())
                || !Objects.equals(image.mediaType(), detail.images().get(i).mediaType())) fail("INVALID_SOURCE_PRODUCT");
        }
        try {
            return products.normalize(new Input(product.id(), product.revision(), product.name(), product.categoryCode(),
                product.factoryCode(), product.factoryModel(), detail.variants(), snapshot.images().stream()
                    .map(i -> new ImageInput(null, i.mediaType(), i.content())).toList()), product.factoryCode());
        } catch (BusinessException error) { throw new ProductSyncClient.SyncException("INVALID_SOURCE_PRODUCT"); }
    }

    private void id(String value) {
        if (value == null || value.isBlank() || value.length() > 64) fail("INVALID_SOURCE_PRODUCT");
    }

    private static void fail(String code) { throw new ProductSyncClient.SyncException(code); }

    void failedProduct(String id, String code) {
        jdbc.update("""
            insert into office_product_sync_state(source, workspace_id, product_id, status, error_code, attempts, next_attempt_at)
            values (?, ?, ?, ?, ?, 1, now() + interval '20 seconds') on conflict(source, workspace_id, product_id)
            do update set status = excluded.status, error_code = excluded.error_code,
                attempts = office_product_sync_state.attempts + 1,
                next_attempt_at = now() + make_interval(secs => least(900, 20 * (1 << least(office_product_sync_state.attempts, 6))))
            """, config.getSource(), config.getWorkspaceId(), id, code.contains("CONFLICT") || code.contains("REGRESSED")
                ? "CONFLICT" : "FAILED", code);
    }

    public Map<String, Object> status() {
        var runs = jdbc.queryForList("select status, started_at, finished_at, last_success_at, error_code, next_attempt_at from office_product_sync_run where source = ? and workspace_id = ?",
            config.getSource(), config.getWorkspaceId());
        var failures = jdbc.queryForList("select product_id, status, error_code, attempts, next_attempt_at from office_product_sync_state where source = ? and workspace_id = ? and status <> 'SYNCED' order by product_id limit 100",
            config.getSource(), config.getWorkspaceId());
        return Map.of("enabled", config.isEnabled(), "source", config.getSource(), "run", runs.isEmpty() ? Map.of() : runs.get(0), "failures", failures);
    }
}
