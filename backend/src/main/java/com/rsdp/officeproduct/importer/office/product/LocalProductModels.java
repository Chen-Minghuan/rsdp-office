package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public final class LocalProductModels {
    public static final int MAX_PRODUCTS = 100;
    public static final int MAX_VARIANTS = 30;
    public static final int MAX_IMAGES = 6;
    public static final int MAX_IMAGE_BYTES = 2 * 1024 * 1024;
    public static final int MAX_BATCH_IMAGE_BYTES = 12 * 1024 * 1024;
    public static final String SHELF_ON = "on";
    public static final String SHELF_OFF = "off";

    private LocalProductModels() {}

    public record Variant(String id, String name, BigDecimal widthMm, BigDecimal depthMm, BigDecimal heightMm,
                          String sizeText, String color, String material,
                          @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal referencePrice,
                          @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal factoryPrice,
                          @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean clearReferencePrice,
                          @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean clearFactoryPrice) {
        // 旧客户端可能省略价格，更新已有规格时仅显式清空指令可删除原价。
        public Variant(String id, String name, BigDecimal widthMm, BigDecimal depthMm, BigDecimal heightMm,
                       String sizeText, String color, String material, BigDecimal referencePrice, BigDecimal factoryPrice) {
            this(id, name, widthMm, depthMm, heightMm, sizeText, color, material, referencePrice, factoryPrice, false, false);
        }

        // 保留已有售价契约，存量请求和 Office 同步不携带出厂价。
        public Variant(String id, String name, BigDecimal widthMm, BigDecimal depthMm, BigDecimal heightMm,
                       String sizeText, String color, String material, BigDecimal referencePrice) {
            this(id, name, widthMm, depthMm, heightMm, sizeText, color, material, referencePrice, null);
        }

        Variant withPrices(BigDecimal sale, BigDecimal factory) {
            return new Variant(id, name, widthMm, depthMm, heightMm, sizeText, color, material, sale, factory);
        }
    }
    public record ImageInput(String id, String mediaType, byte[] content) {}
    public record ImageRef(String id, String mediaType) {}
    public record Input(String id, Integer revision, String name, String categoryCode, String factoryCode,
                        String factoryModel, List<Variant> variants, List<ImageInput> images, String productLevel) {
        public Input(String id, Integer revision, String name, String categoryCode, String factoryCode,
                     String factoryModel, List<Variant> variants, List<ImageInput> images) {
            this(id, revision, name, categoryCode, factoryCode, factoryModel, variants, images, null);
        }
    }
    public record SaveRequest(UUID batchId, List<Input> products, UUID previewId,
                              @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean skipExisting) {
        public SaveRequest(UUID batchId, List<Input> products, UUID previewId) { this(batchId, products, previewId, false); }
        SaveRequest(UUID batchId, List<Input> products) { this(batchId, products, null); }
    }
    public record Saved(String id, int revision, String name) {}
    public record Summary(String id, int revision, String name, String categoryCode, String factoryCode,
                          String factoryModel, String shelfStatus, String productLevel) {
        public Summary(String id, int revision, String name, String categoryCode, String factoryCode,
                       String factoryModel, String shelfStatus) {
            this(id, revision, name, categoryCode, factoryCode, factoryModel, shelfStatus, null);
        }
        public Summary(String id, int revision, String name, String categoryCode, String factoryCode,
                       String factoryModel) {
            this(id, revision, name, categoryCode, factoryCode, factoryModel, SHELF_ON, null);
        }
    }
    public record CatalogItem(String id, int revision, String name, String categoryCode, String factoryCode,
                              String factoryModel, String primaryImageId, BigDecimal minReferencePrice,
                              boolean multipleVariants, String shelfStatus, String productLevel) {
        public CatalogItem(String id, int revision, String name, String categoryCode, String factoryCode,
                           String factoryModel, String primaryImageId, BigDecimal minReferencePrice,
                           boolean multipleVariants, String shelfStatus) {
            this(id, revision, name, categoryCode, factoryCode, factoryModel, primaryImageId, minReferencePrice,
                multipleVariants, shelfStatus, null);
        }
        public CatalogItem(String id, int revision, String name, String categoryCode, String factoryCode,
                           String factoryModel, String primaryImageId, BigDecimal minReferencePrice,
                           boolean multipleVariants) {
            this(id, revision, name, categoryCode, factoryCode, factoryModel, primaryImageId, minReferencePrice,
                multipleVariants, SHELF_ON, null);
        }
    }
    public record Detail(Summary product, List<Variant> variants, List<ImageRef> images, boolean canWrite) {}
    public record Page(boolean canWrite, List<CatalogItem> products, boolean hasMore, long onCount, long offCount) {
        public Page(boolean canWrite, List<CatalogItem> products, boolean hasMore) {
            this(canWrite, products, hasMore, 0, 0);
        }
    }
    public record Capacity(long used, int limit) {}
    public record ShelfProduct(String id, Integer revision) {}
    public record ShelfRequest(UUID batchId, String shelfStatus, List<ShelfProduct> products) {}
    public record ShelfProductResult(String id, String shelfStatus, int revision) {}
    public record ShelfResult(UUID batchId, String shelfStatus, List<ShelfProductResult> products) {}

    record Dimensions(BigDecimal w, BigDecimal d, BigDecimal h, String unit) {}
    record SubmittedVariant(String id, String name, Dimensions dimensions, String sizeText, String color, String material) {}
    record ProductSnapshot(String id, int revision, String name, String categoryCode, String factoryCode,
                           String factoryModel, List<SubmittedVariant> variants, List<ImageInput> images) {}
    record Delivery(int schemaVersion, UUID batchId, String workspaceId, String actorId, String actorName,
                    List<ProductSnapshot> products) {}
}
