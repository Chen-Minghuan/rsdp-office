package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogAccess;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;

@Service
@RequiredArgsConstructor
public class LocalProductService {
    private static final int PAGE_SIZE = 30;
    private static final int WORKSPACE_PRODUCT_LIMIT = 5_000;
    private static final List<String> LEVELS = List.of("S", "A", "B", "C");
    private static final RowMapper<Summary> SUMMARY = (r, i) -> new Summary(
        r.getString("product_id"), r.getInt("revision"), r.getString("name"), r.getString("category_code"),
        r.getString("factory_code"), r.getString("factory_model"), r.getString("shelf_status"),
        r.getString("product_level"));
    private static final RowMapper<ShelfProductRow> SHELF_ROW = (r, i) -> new ShelfProductRow(
        r.getString("product_id"), r.getInt("revision"), r.getString("shelf_status"), r.getString("name"), r.getString("workspace_id"));
    private static final RowMapper<ImageInput> IMAGE = (r, i) -> new ImageInput(r.getString(1), r.getString(2), r.getBytes(3));

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final CurrentUserService currentUser;
    private final OfficeCatalogAccess catalogAccess;
    private final WorkbookPreviewCache previewCache;
    private final LocalCatalogReader catalogReader;
    private final ProductSyncProperties syncProperties;

    public Page list(int page, String search, String status) {
        OfficeUser user = requireMember();
        return listInScope(LocalCatalogReader.Scope.forUser(user), page, search, canWrite(user, currentUser), normalizeShelf(status));
    }

    Page listInWorkspace(String workspace, int page, String search, boolean canWrite) {
        return listInScope(LocalCatalogReader.Scope.workspace(workspace), page, search, canWrite, SHELF_ON);
    }

    private Page listInScope(LocalCatalogReader.Scope scope, int page, String search, boolean canWrite, String shelf) {
        String keyword = search.strip();
        if (keyword.length() > 120) throw new BusinessException("搜索关键词最多 120 个字符");
        long offset = Math.max(0L, (long) page - 1) * PAGE_SIZE;
        List<CatalogItem> rows = catalogReader.rows(scope, keyword, "", "", shelf, offset, PAGE_SIZE + 1);
        var counts = catalogReader.shelfCounts(scope);
        return new Page(canWrite, rows.stream().limit(PAGE_SIZE).toList(), rows.size() > PAGE_SIZE,
            counts.on(), counts.off());
    }

    public Page list(int page, String search) {
        return list(page, search, SHELF_ON);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ShelfResult shelf(ShelfRequest request) {
        OfficeUser user = requireWriter();
        String workspace = user.getWorkspaceId();
        lockWorkspaceForWriter(user);
        List<ShelfProduct> products = validatedProducts(request);
        String target = request.shelfStatus().strip();
        List<String> sortedIds = products.stream().map(ShelfProduct::id).sorted().toList();

        // 以商品 ID 排序后的规范化请求计算幂等哈希，同批次重试与商品顺序无关。
        List<ShelfProduct> canonical = products.stream().sorted(Comparator.comparing(ShelfProduct::id)).toList();
        String requestHash = hash(writeJson(new ShelfIdempotency(target, canonical)));
        ShelfResult previous = previousShelf(user, request.batchId(), target, requestHash);
        if (previous != null) return previous;

        List<ShelfProductRow> rows = lockProducts(workspace, sortedIds);
        // 并发下同一 batchId 的另一请求可能已先提交，锁内再查一次避免主键冲突。
        ShelfResult raced = previousShelf(user, request.batchId(), target, requestHash);
        if (raced != null) return raced;
        if (rows.size() != sortedIds.size()) {
            throw new BusinessException(404, "部分商品不存在或不可操作");
        }
        Map<String, ShelfProductRow> byId = new HashMap<>();
        for (ShelfProductRow row : rows) byId.put(row.id(), row);

        String verb = SHELF_OFF.equals(target) ? "下架" : "上架";
        List<String> conflicts = new ArrayList<>();
        for (ShelfProduct product : products) {
            ShelfProductRow row = byId.get(product.id());
            if (!target.equals(row.shelfStatus()) && !Objects.equals(product.revision(), row.revision())) {
                conflicts.add(row.name());
            }
        }
        if (!conflicts.isEmpty()) {
            throw new BusinessException(409, "本次未" + verb + "任何商品。以下商品资料已变化，请刷新后重试："
                + String.join("、", conflicts));
        }
        if (SHELF_ON.equals(target)) {
            List<String> missingSpecs = rows.stream().filter(row -> !target.equals(row.shelfStatus())
                    && !hasActiveVariant(row.workspace(), row.id()))
                .map(ShelfProductRow::name).toList();
            if (!missingSpecs.isEmpty()) {
                throw new BusinessException("以下商品没有有效规格，无法上架：" + String.join("、", missingSpecs));
            }
        }

        List<ShelfProductResult> results = new ArrayList<>();
        for (ShelfProduct product : products) {
            ShelfProductRow row = byId.get(product.id());
            int revision = row.revision();
            if (!target.equals(row.shelfStatus())) {
                revision = row.revision() + 1;
                jdbc.update("""
                    update office_product set shelf_status = ?, revision = ?, updated_by = ?, updated_at = now()
                    where workspace_id = ? and product_id = ?
                    """, target, revision, user.getUserId(), row.workspace(), product.id());
                audit(user.getUserId(), "PRODUCT_SHELF_CHANGED", product.id(), "shelfStatus=" + target + "; revision=" + revision);
            }
            results.add(new ShelfProductResult(product.id(), target, revision));
        }
        ShelfResult result = new ShelfResult(request.batchId(), target, results);
        jdbc.update("""
            insert into office_product_shelf_batch(workspace_id, batch_id, actor_id, target_status, request_hash, result)
            values (?, ?, ?, ?, ?, ?::jsonb)
            """, workspace, request.batchId(), user.getUserId(), target, requestHash, writeJson(result));
        return result;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void delete(String productId) {
        OfficeUser user = requireWriter();
        String workspace = user.getWorkspaceId();
        lockWorkspaceForWriter(user);
        if (productId == null || productId.isBlank()) throw new BusinessException("商品编号不能为空");
        String id = productId.strip();
        workspace = productWorkspace(user, id);
        ShelfProductRow row = jdbc.query("""
            select product_id, revision, shelf_status, name, workspace_id from office_product
            where workspace_id = ? and product_id = ? for update
            """, SHELF_ROW, workspace, id).stream().findFirst()
            .orElseThrow(() -> new BusinessException(404, "商品不存在或不可操作"));
        if (SHELF_ON.equals(row.shelfStatus())) {
            throw new BusinessException(409, "请先下架再删除");
        }
        jdbc.update("delete from office_product_image where workspace_id = ? and product_id = ?", workspace, id);
        jdbc.update("delete from office_product_variant where workspace_id = ? and product_id = ?", workspace, id);
        // 留同步墓碑，源端后续变更不得把本机删除的商品重新导入并自动上架。
        jdbc.update("""
            update office_product_sync_state set deleted_at = now()
            where source = ? and workspace_id = ? and deleted_at is null
              and (product_id = ? or local_product_id = ?)
            """, syncProperties.getSource(), workspace, id, id);
        jdbc.update("delete from office_product where workspace_id = ? and product_id = ?", workspace, id);
        audit(user.getUserId(), "PRODUCT_DELETED", id, "name=" + row.name() + "; revision=" + row.revision());
    }

    private List<ShelfProduct> validatedProducts(ShelfRequest request) {
        if (request == null || request.batchId() == null || request.products() == null || request.products().isEmpty()) {
            throw new BusinessException("请选择至少一件商品并提供批次编号");
        }
        if (request.products().size() > MAX_PRODUCTS) {
            throw new BusinessException("单批最多操作 " + MAX_PRODUCTS + " 件商品");
        }
        if (!SHELF_ON.equals(request.shelfStatus()) && !SHELF_OFF.equals(request.shelfStatus())) {
            throw new BusinessException("上下架状态无效");
        }
        List<ShelfProduct> products = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (ShelfProduct product : request.products()) {
            if (product == null || product.id() == null || product.id().isBlank() || product.revision() == null) {
                throw new BusinessException("商品编号与版本不能为空");
            }
            if (!ids.add(product.id().strip())) throw new BusinessException("同一批商品编号不能重复");
            products.add(new ShelfProduct(product.id().strip(), product.revision()));
        }
        return products;
    }

    private List<ShelfProductRow> lockProducts(String workspace, List<String> ids) {
        return scopedJdbc().query("select p.* from office_product p where "
            + LocalProductVisibility.predicate("p.workspace_id")
            + " and p.product_id in (:ids) order by p.product_id for update of p",
            LocalCatalogReader.Scope.catalog(workspace).parameters().addValue("ids", ids), SHELF_ROW);
    }

    private boolean hasActiveVariant(String workspace, String productId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists (select 1 from office_product_variant where workspace_id = ? and product_id = ? and active)
            """, Boolean.class, workspace, productId));
    }

    private ShelfResult previousShelf(OfficeUser user, UUID batchId, String target, String hash) {
        return jdbc.query("""
            select actor_id, target_status, request_hash, result::text from office_product_shelf_batch
            where workspace_id = ? and batch_id = ?
            """, (r, i) -> {
                if (!user.getUserId().equals(r.getString(1))) {
                    throw new BusinessException(409, "此批次编号已用于另一项操作");
                }
                if (!target.equals(r.getString(2)) || !hash.equals(r.getString(3))) {
                    throw new BusinessException(409, "此批次编号已用于另一项请求");
                }
                return shelfResult(r.getString(4));
            }, user.getWorkspaceId(), batchId).stream().findFirst().orElse(null);
    }

    private ShelfResult shelfResult(String value) {
        try {
            return json.readValue(value, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("读取上下架回执失败", e);
        }
    }

    private void audit(String actorId, String action, String targetId, String detail) {
        jdbc.update("""
            insert into office_audit_log(actor_user_id, action, target_type, target_id, detail)
            values (?, ?, 'PRODUCT', ?, ?)
            """, actorId, action, targetId, detail);
    }

    void lockWorkspace(String workspace) {
        // Shared catalog model uniqueness and cross-origin edits use the same lock as product sync.
        jdbc.query("select pg_advisory_xact_lock(hashtextextended(?, 0))", (r, i) -> 0, LocalProductVisibility.WRITE_LOCK);
    }

    private String normalizeShelf(String status) {
        if (status == null || status.isBlank()) return SHELF_ON;
        String value = status.strip();
        if (!SHELF_ON.equals(value) && !SHELF_OFF.equals(value)) throw new BusinessException("商品状态筛选无效");
        return value;
    }

    private record ShelfProductRow(String id, int revision, String shelfStatus, String name, String workspace) {}
    private record ShelfIdempotency(String shelfStatus, List<ShelfProduct> products) {}

    public List<CatalogItem> catalogItems(Collection<String> ids) {
        if (ids.isEmpty()) return List.of();
        var scope = LocalCatalogReader.Scope.forUser(currentUser.currentUser());
        return scope.canRead() ? catalogReader.findByIds(scope, ids) : List.of();
    }

    public void requireVisible(String productId) {
        find(productWorkspace(currentUser.currentUser(), productId), productId);
    }

    public Capacity capacity() {
        return capacity(requireMember().getWorkspaceId());
    }

    private Capacity capacity(String workspace) {
        long used = jdbc.queryForObject("select count(*) from office_product where workspace_id = ?", Long.class, workspace);
        return new Capacity(used, WORKSPACE_PRODUCT_LIMIT);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Detail detail(String productId) {
        OfficeUser user = currentUser.currentUser();
        return detailInWorkspace(productWorkspace(user, productId), productId, canWrite(user, currentUser), canPrice(user));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Detail detailInWorkspace(String workspace, String productId, boolean canWrite) {
        return detailInWorkspace(workspace, productId, canWrite, false);
    }

    private Detail detailInWorkspace(String workspace, String productId, boolean canWrite, boolean canPrice) {
        Summary product = find(workspace, productId);
        List<Variant> variants = jdbc.query("""
            select variant_id, display_name, width_mm, depth_mm, height_mm, size_text, color_text, material_text,
                   reference_price, case when ? then factory_price end as factory_price
            from office_product_variant where workspace_id = ? and product_id = ? and active
            order by position
            """, (r, i) -> new Variant(r.getString("variant_id"), r.getString("display_name"),
            r.getBigDecimal("width_mm"), r.getBigDecimal("depth_mm"), r.getBigDecimal("height_mm"),
            r.getString("size_text"), r.getString("color_text"), r.getString("material_text"),
            r.getBigDecimal("reference_price"), r.getBigDecimal("factory_price")), canPrice, workspace, productId);
        List<ImageRef> images = jdbc.query("""
            select image_id, media_type from office_product_image
            where workspace_id = ? and product_id = ? and position is not null order by position, image_id
            """, (r, i) -> new ImageRef(r.getString(1), r.getString(2)), workspace, productId);
        return new Detail(product, variants, images, canWrite);
    }

    public ImageInput image(String id) {
        var scope = LocalCatalogReader.Scope.forUser(currentUser.currentUser());
        if (!scope.canRead()) throw new AccessDeniedException("请使用工作区账号登录");
        return scopedJdbc().query("select i.image_id, i.media_type, i.content from office_product_image i where "
            + LocalProductVisibility.predicate("i.workspace_id") + " and i.image_id = :id and i.position is not null",
            scope.parameters().addValue("id", id), IMAGE).stream().findFirst()
            .orElseThrow(() -> new BusinessException(404, "图片不存在"));
    }

    ImageInput imageInWorkspace(String workspace, String id) {
        return jdbc.query("""
            select image_id, media_type, content from office_product_image
            where workspace_id = ? and image_id = ? and position is not null
            """, IMAGE,
            workspace, id).stream().findFirst().orElseThrow(() -> new BusinessException(404, "图片不存在"));
    }

    private String productWorkspace(OfficeUser user, String productId) {
        var scope = LocalCatalogReader.Scope.forUser(user);
        if (!scope.canRead()) throw new AccessDeniedException("请使用工作区账号登录");
        return scopedJdbc().queryForList("select p.workspace_id from office_product p where "
            + LocalProductVisibility.predicate("p.workspace_id") + " and p.product_id = :id",
            scope.parameters().addValue("id", productId), String.class)
            .stream().findFirst().orElseThrow(() -> new BusinessException(404, "商品不存在"));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public List<Saved> save(SaveRequest request) {
        OfficeUser user = requireWriter();
        String workspace = user.getWorkspaceId();
        if (request.batchId() == null || request.products() == null || request.products().isEmpty()
                || request.products().size() > MAX_PRODUCTS) {
            throw new BusinessException("每批须包含 1–100 个商品并提供批次编号");
        }
        String boundFactory = boundFactory(workspace);
        // 商品维护与同步共用事务锁，保护共享目录的型号唯一及原来源名额、批次和版本。
        lockWorkspaceForWriter(user);
        boolean usesPreview = request.previewId() != null;
        boolean hashRequest = usesPreview || request.skipExisting();
        String requestHash = hashRequest ? hash(writeJson(request)) : null;
        if (hashRequest) {
            List<Saved> previous = previousSave(user, request.batchId(), requestHash,
                () -> legacySaveHash(request, request.products()));
            if (previous != null) return previous;
        }
        var materialized = usesPreview ? previewCache.materialize(request, user) : null;
        var submitted = materialized == null ? request.products() : materialized.products();
        if (request.skipExisting()) {
            if (submitted.stream().anyMatch(input -> input != null && input.id() != null)) {
                throw new BusinessException("批量跳过已有型号仅适用于新增导入");
            }
            Set<String> seenModels = new HashSet<>(existingModels(workspace, boundFactory));
            submitted = submitted.stream().filter(input -> input == null
                || seenModels.add(required(input.factoryModel(), "厂内型号", 64))).toList();
        }
        List<Input> inputs = submitted.stream().map(input -> {
            String factory = boundFactory;
            if (input != null && input.id() != null) {
                String origin = productWorkspace(user, input.id());
                factory = boundFactory(origin);
                if (factory == null) factory = find(origin, input.id()).factoryCode();
            }
            return normalize(input, factory);
        }).toList();
        long newImageBytes = inputs.stream().flatMap(input -> input.images().stream()).filter(image -> image.id() == null)
            .mapToLong(image -> image.content().length).sum();
        if (newImageBytes > MAX_BATCH_IMAGE_BYTES) throw new BusinessException("每批商品图片合计不可超过 12 MB");
        if (!hashRequest) {
            requestHash = hash(writeJson(inputs));
            List<Saved> previous = previousSave(user, request.batchId(), requestHash,
                () -> legacySaveHash(inputs, inputs));
            if (previous != null) return previous;
        }

        long additions = inputs.stream().filter(input -> input.id() == null).count();
        if (additions > 0) {
            var capacity = capacity(workspace);
            long remaining = Math.max(0, capacity.limit() - capacity.used());
            if (additions > remaining) {
                throw new BusinessException(409, "本工作区最多录入 " + capacity.limit() + " 件商品，当前还可录入 " + remaining + " 件");
            }
        }

        Set<List<String>> models = new HashSet<>();
        Set<String> editedIds = new HashSet<>();
        List<ProductSnapshot> products = new ArrayList<>();
        Map<String, List<ProductSnapshot>> productsByOrigin = new HashMap<>();
        long imageBytes = 0;
        for (Input input : inputs) {
            if (!models.add(List.of(input.factoryCode(), input.factoryModel()))
                    || (input.id() != null && !editedIds.add(input.id()))) {
                throw new BusinessException("同一批中商品或厂内型号重复");
            }
            String origin = input.id() == null ? workspace : productWorkspace(user, input.id());
            ProductSnapshot saved = saveProduct(origin, user.getUserId(), input, boundFactory(origin) != null, canPrice(user));
            imageBytes += saved.images().stream().mapToLong(image -> image.content().length).sum();
            if (imageBytes > MAX_BATCH_IMAGE_BYTES) throw new BusinessException("每批商品图片合计不可超过 12 MB");
            products.add(saved);
            productsByOrigin.computeIfAbsent(origin, ignored -> new ArrayList<>()).add(saved);
        }
        List<Saved> result = products.stream().map(p -> new Saved(p.id(), p.revision(), p.name())).toList();
        var ownProducts = productsByOrigin.getOrDefault(workspace, List.of());
        var delivery = boundFactory == null || ownProducts.isEmpty() ? null
            : writeJson(new Delivery(1, request.batchId(), workspace, user.getUserId(), user.getDisplayName(), ownProducts));
        var source = materialized == null ? null : materialized.source();
        jdbc.update("""
            insert into office_product_outbox(workspace_id, batch_id, actor_id, request_hash, payload, result,
                import_workbook_id, import_file_name, import_file_bytes)
            values (?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?)
            """, workspace, request.batchId(), user.getUserId(), requestHash, delivery, writeJson(result),
            request.previewId(), source == null ? null : source.fileName(), source == null ? null : source.fileBytes());
        // Keep upstream factory routing on the product's origin, while retaining the actual editor.
        for (var entry : productsByOrigin.entrySet()) {
            String origin = entry.getKey();
            if (origin.equals(workspace) || boundFactory(origin) == null) continue;
            UUID batch = UUID.nameUUIDFromBytes((workspace + ":" + request.batchId() + ":" + origin).getBytes(StandardCharsets.UTF_8));
            String payload = writeJson(new Delivery(1, batch, origin, user.getUserId(), user.getDisplayName(), entry.getValue()));
            jdbc.update("""
                insert into office_product_outbox(workspace_id, batch_id, actor_id, request_hash, payload, result)
                values (?, ?, ?, ?, ?::jsonb, ?::jsonb)
                """, origin, batch, user.getUserId(), requestHash, payload,
                writeJson(entry.getValue().stream().map(p -> new Saved(p.id(), p.revision(), p.name())).toList()));
        }
        return result;
    }

    private List<Saved> previousSave(OfficeUser user, UUID batchId, String hash, Supplier<String> legacyHash) {
        return jdbc.query("""
            select actor_id, request_hash, result::text from office_product_outbox where workspace_id = ? and batch_id = ?
            """, (r, i) -> {
                String savedHash = r.getString(2);
                if (!user.getUserId().equals(r.getString(1))
                    || (!hash.equals(savedHash) && (savedHash == null || !savedHash.equals(legacyHash.get())))) {
                    throw new BusinessException(409, "此批次编号已用于另一项保存");
                }
                return savedResult(r.getString(3));
            }, user.getWorkspaceId(), batchId).stream().findFirst().orElse(null);
    }

    private String legacySaveHash(Object request, List<Input> inputs) {
        // 升级前的回执没有等级字段，只有无等级的请求可以复用这些回执。
        if (inputs.stream().anyMatch(input -> input != null && input.productLevel() != null
            && !input.productLevel().isBlank())) return null;
        try {
            return hash(json.copy().addMixIn(Input.class, LevelLessInput.class).writeValueAsString(request));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("本地商品序列化失败", e);
        }
    }

    private interface LevelLessInput {
        @JsonIgnore String productLevel();
    }

    private ProductSnapshot saveProduct(String workspace, String actor, Input input, boolean ownFactory, boolean canPrice) {
        String id = input.id() == null ? UUID.randomUUID().toString() : input.id();
        int revision = 1;
        boolean duplicate = modelExists(workspace, input.factoryCode(), input.factoryModel(), id, false);
        if (duplicate) throw new BusinessException(409, "商品库已存在商品型号 " + input.factoryModel());
        if (input.id() == null) {
            jdbc.update("""
                insert into office_product(product_id, workspace_id, name, category_code, factory_code, factory_model,
                    product_level, revision, created_by, updated_by) values (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """, id, workspace, input.name(), input.categoryCode(), input.factoryCode(), input.factoryModel(),
                input.productLevel(), actor, actor);
        } else {
            Summary current = find(workspace, id);
            if (ownFactory && !current.factoryCode().isEmpty() && !current.factoryCode().equals(input.factoryCode())) {
                throw new BusinessException(409, "该商品的历史供应厂与工作区绑定不一致，请联系管理员核对");
            }
            if (!Objects.equals(input.revision(), current.revision())) {
                throw new BusinessException(409, "商品已被修改，请刷新后重新编辑");
            }
            revision = current.revision() + 1;
            int updated = jdbc.update("""
                update office_product set name = ?, category_code = ?, factory_code = ?, factory_model = ?,
                    product_level = ?, revision = ?, updated_by = ?, updated_at = now()
                where workspace_id = ? and product_id = ? and revision = ?
                """, input.name(), input.categoryCode(), input.factoryCode(), input.factoryModel(),
                input.productLevel(), revision, actor, workspace, id, current.revision());
            if (updated != 1) throw new BusinessException(409, "商品已被修改，请刷新后重新编辑");
        }
        List<SubmittedVariant> variants = saveVariants(workspace, id, input.variants(), canPrice);
        List<ImageInput> images = saveImages(workspace, id, input.images());
        return new ProductSnapshot(id, revision, input.name(), input.categoryCode(), input.factoryCode(),
            input.factoryModel(), variants, images);
    }

    private List<SubmittedVariant> saveVariants(String workspace, String product, List<Variant> inputs, boolean canPrice) {
        // 旧编辑器可能原样回传售价。只允许回传相同值，省略或置空均不删除已有价格。
        if (!canPrice) {
            var prices = new HashMap<String, BigDecimal>();
            if (inputs.stream().anyMatch(v -> v.referencePrice() != null && v.id() != null)) {
                jdbc.query("""
                    select variant_id, reference_price from office_product_variant
                    where workspace_id = ? and product_id = ? and active
                    """, row -> { prices.put(row.getString(1), row.getBigDecimal(2)); }, workspace, product);
            }
            for (var variant : inputs) {
                if (variant.clearFactoryPrice() || variant.clearReferencePrice() || variant.factoryPrice() != null
                        || variant.referencePrice() != null
                        && !variant.referencePrice().equals(prices.get(variant.id()))) {
                    throw new AccessDeniedException("仅数据录入员可设置出厂价和售价");
                }
            }
        }
        jdbc.update("update office_product_variant set active = false where workspace_id = ? and product_id = ?",
            workspace, product);
        List<SubmittedVariant> result = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (Variant variant : inputs) {
            String id = variant.id() == null ? UUID.randomUUID().toString() : variant.id();
            if (!seen.add(id)) throw new BusinessException("商品规格重复");
            if (variant.id() == null) {
                jdbc.update("""
                    insert into office_product_variant(variant_id, workspace_id, product_id, display_name,
                        width_mm, depth_mm, height_mm, size_text, color_text, material_text, position, reference_price, factory_price)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, id, workspace, product, variant.name(), variant.widthMm(), variant.depthMm(), variant.heightMm(),
                    variant.sizeText(), variant.color(), variant.material(), result.size(), variant.referencePrice(), variant.factoryPrice());
            } else if (jdbc.update("""
                update office_product_variant set display_name = ?, width_mm = ?, depth_mm = ?, height_mm = ?,
                    size_text = ?, color_text = ?, material_text = ?, position = ?, active = true,
                    reference_price = case when ? then ? else reference_price end,
                    factory_price = case when ? then ? else factory_price end
                where workspace_id = ? and product_id = ? and variant_id = ?
                """, variant.name(), variant.widthMm(), variant.depthMm(), variant.heightMm(), variant.sizeText(),
                variant.color(), variant.material(), result.size(),
                canPrice && (variant.referencePrice() != null || variant.clearReferencePrice()), variant.referencePrice(),
                canPrice && (variant.factoryPrice() != null || variant.clearFactoryPrice()), variant.factoryPrice(),
                workspace, product, id) != 1) {
                throw new BusinessException("规格不属于当前商品");
            }
            var dimensions = new Dimensions(variant.widthMm(), variant.depthMm(), variant.heightMm(), "mm");
            result.add(new SubmittedVariant(id, variant.name(), dimensions, variant.sizeText(), variant.color(), variant.material()));
        }
        return result;
    }

    private List<ImageInput> saveImages(String workspace, String product, List<ImageInput> inputs) {
        List<ImageInput> current = jdbc.query("""
            select image_id, media_type, content from office_product_image
            where workspace_id = ? and product_id = ? and position is not null
            """, (r, i) -> new ImageInput(r.getString(1), r.getString(2), r.getBytes(3)), workspace, product);
        jdbc.update("update office_product_image set position = null where workspace_id = ? and product_id = ?",
            workspace, product);
        List<ImageInput> result = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (ImageInput input : inputs) {
            ImageInput image;
            if (input.id() == null) {
                image = new ImageInput(UUID.randomUUID().toString(), input.mediaType(), input.content());
                jdbc.update("""
                    insert into office_product_image(image_id, workspace_id, product_id, media_type, content, position)
                    values (?, ?, ?, ?, ?, ?)
                    """, image.id(), workspace, product, image.mediaType(), image.content(), result.size());
            } else {
                image = current.stream().filter(item -> item.id().equals(input.id())).findFirst()
                    .orElseThrow(() -> new BusinessException("图片不属于当前商品"));
                jdbc.update("update office_product_image set position = ? where image_id = ?", result.size(), image.id());
            }
            if (!seen.add(image.id())) throw new BusinessException("商品图片重复");
            result.add(image);
        }
        return result;
    }

    private Summary find(String workspace, String id) {
        return jdbc.query("select * from office_product where workspace_id = ? and product_id = ?", SUMMARY,
            workspace, id).stream().findFirst().orElseThrow(() -> new BusinessException(404, "商品不存在"));
    }

    OfficeUser requireWriter() {
        OfficeUser user = requireMember();
        if (!canWrite(user, currentUser)) throw new AccessDeniedException("当前账号没有商品录入权限");
        return user;
    }

    private void lockWorkspaceForWriter(OfficeUser user) {
        lockWorkspace(user.getWorkspaceId());
        // 工作区转为经销区时使用同一商品库锁，持锁后复核工厂员工授权。
        if ("USER".equals(user.getRole()) && !canWrite(user, currentUser)) {
            throw new AccessDeniedException("当前账号没有商品录入权限");
        }
    }

    String boundFactory(String workspace) {
        return catalogAccess.boundFactoryCode(workspace);
    }

    List<String> existingModels(String workspace, String factoryCode) {
        String factory = factoryCode == null ? "" : factoryCode.strip().toUpperCase(Locale.ROOT);
        return scopedJdbc().queryForList("select distinct p.factory_model from office_product p where "
            + LocalProductVisibility.predicate("p.workspace_id") + " and (:factory = '' or p.factory_code = :factory)",
            LocalCatalogReader.Scope.catalog(workspace).parameters().addValue("factory", factory), String.class);
    }

    boolean modelExists(String workspace, String factory, String model, String excluding, boolean matchUnspecified) {
        return Boolean.TRUE.equals(scopedJdbc().queryForObject("select exists(select 1 from office_product p where "
            + LocalProductVisibility.predicate("p.workspace_id")
            + " and p.product_id <> :id and p.factory_model = :model"
            + " and (:factory = '' or p.factory_code = :factory or (:unspecified and p.factory_code = '')))",
            LocalCatalogReader.Scope.catalog(workspace).parameters().addValue("factory", factory).addValue("model", model)
                .addValue("id", excluding).addValue("unspecified", matchUnspecified), Boolean.class));
    }

    private NamedParameterJdbcTemplate scopedJdbc() {
        return new NamedParameterJdbcTemplate(jdbc);
    }

    private OfficeUser requireMember() {
        OfficeUser user = currentUser.currentUser();
        if (user == null || user.getWorkspaceId() == null) throw new AccessDeniedException("请使用工作区账号登录");
        return user;
    }

    static boolean canPrice(OfficeUser user) {
        return user != null && "DATA_ENTRY".equals(user.getRole()) && user.getWorkspaceId() != null
            && !user.getWorkspaceId().isBlank() && !Boolean.TRUE.equals(user.getIsSystemAdmin());
    }

    public static boolean canWrite(OfficeUser user, CurrentUserService users) {
        return user != null && user.getWorkspaceId() != null && !user.getWorkspaceId().isBlank()
            && !Boolean.TRUE.equals(user.getIsSystemAdmin()) && !OfficeProjectAccessService.isFactorySales(user)
            && ("DEALER".equals(user.getRole()) || canPrice(user)
                || "USER".equals(user.getRole()) && Boolean.TRUE.equals(user.getProductEntryEnabled())
                    && users.hasFactoryProductEntry(user));
    }

    Input normalize(Input input, String boundFactory) {
        if (input == null || input.variants() == null || input.variants().isEmpty() || input.variants().size() > MAX_VARIANTS) {
            throw new BusinessException("每个商品须有 1–30 个规格");
        }
        var variants = input.variants().stream().map(v -> {
            if (v == null) throw new BusinessException("规格资料不能为空");
            if ((v.clearFactoryPrice() && v.factoryPrice() != null)
                    || (v.clearReferencePrice() && v.referencePrice() != null)) {
                throw new BusinessException("同一项价格不能同时填写和清空");
            }
            return new Variant(v.id(), required(v.name(), "规格名称", 128), mm(v.widthMm(), "宽度"),
                mm(v.depthMm(), "进深"), v.heightMm() == null ? null : mm(v.heightMm(), "高度"),
                optional(v.sizeText(), "尺寸原文", 64), optional(v.color(), "颜色", 64), optional(v.material(), "材质", 128),
                price(v.referencePrice(), "售价"), price(v.factoryPrice(), "出厂价"),
                v.clearReferencePrice(), v.clearFactoryPrice());
        }).toList();
        var images = input.images() == null ? List.<ImageInput>of() : input.images();
        if (images.size() > MAX_IMAGES) throw new BusinessException("每个商品最多 6 张图片");
        for (ImageInput image : images) {
            if (image == null || (image.id() != null && image.content() != null)) throw new BusinessException("图片资料不符");
            if (image.id() == null) validateImage(image);
        }
        return new Input(input.id(), input.revision(), required(input.name(), "商品名称", 200),
            required(input.categoryCode(), "分类编码", 16).toUpperCase(Locale.ROOT),
            boundFactory == null || boundFactory.isEmpty() ? "" : required(boundFactory, "供应厂编码", 16).toUpperCase(Locale.ROOT),
            required(input.factoryModel(), "厂内型号", 64), variants, images, normalizeLevel(input.productLevel()));
    }

    private static String normalizeLevel(String value) {
        if (value == null || value.isBlank()) return null;
        Set<String> found = new HashSet<>();
        for (String raw : value.split("[,\\s/、]+")) {
            String token = raw.strip().toUpperCase(Locale.ROOT);
            if (token.isEmpty()) continue;
            if (!LEVELS.contains(token)) throw new BusinessException("商品等级须为 S、A、B 或 C");
            found.add(token);
        }
        if (found.isEmpty()) return null;
        return LEVELS.stream().filter(found::contains).collect(Collectors.joining(","));
    }

    static void validateImage(ImageInput image) {
        byte[] bytes = image.content();
        if (bytes == null || bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) {
            throw new BusinessException("单张图片必须有效且不超过 2 MB");
        }
        String mime = switch (HexFormat.of().formatHex(bytes, 0, 4)) {
            case "89504e47" -> (HexFormat.of().formatHex(bytes, 4, 8).equals("0d0a1a0a")) ? "image/png" : "";
            case "52494646" -> new String(bytes, 8, 4, StandardCharsets.US_ASCII).equals("WEBP") ? "image/webp" : "";
            default -> HexFormat.of().formatHex(bytes, 0, 3).equals("ffd8ff") ? "image/jpeg" : "";
        };
        if (mime.isEmpty() || !mime.equals(image.mediaType())) throw new BusinessException("图片格式须为 JPG、PNG 或 WebP");
    }

    private BigDecimal mm(BigDecimal value, String label) {
        if (value == null || value.signum() <= 0 || value.compareTo(BigDecimal.valueOf(100_000)) > 0
                || value.stripTrailingZeros().scale() > 2) {
            throw new BusinessException(label + "须为 0–100000 毫米之间的正数，最多两位小数");
        }
        return value.setScale(2);
    }

    static BigDecimal price(BigDecimal amount, String label) {
        if (amount == null) return null;
        if (amount.signum() <= 0 || amount.compareTo(new BigDecimal("9999999999.99")) > 0
                || amount.stripTrailingZeros().scale() > 2) {
            throw new BusinessException(label + "须为正数，最多十位整数和两位小数");
        }
        return amount.setScale(2);
    }

    private String required(String value, String label, int max) {
        String text = optional(value, label, max);
        if (text == null) throw new BusinessException(label + "不能为空");
        return text;
    }

    private String optional(String value, String label, int max) {
        if (value == null || value.isBlank()) return null;
        String text = value.strip();
        if (text.length() > max) throw new BusinessException(label + "长度超过 " + max);
        return text;
    }

    private String writeJson(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("本地商品序列化失败", e);
        }
    }

    private List<Saved> savedResult(String value) {
        try {
            return json.readValue(value, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("读取商品保存回执失败", e);
        }
    }

    private String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
