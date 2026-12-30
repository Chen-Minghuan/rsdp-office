package com.rsdp.officeproduct.importer.office.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.util.List;

public final class OfficeProductBundleDtos {
    private OfficeProductBundleDtos() {}

    public record Item(String rspuId, String variantId, int quantity) {}
    /** 可用性与展示单价均按当前目录和工作区查询。 */
    public record SavedItem(String rspuId, String variantId, int quantity, String name, String variant, String imageUrl,
                            boolean available, @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal unitPrice) {}
    public record Bundle(String bundleId, String name, int revision, List<SavedItem> items,
                         boolean personalFavorite, List<String> projectFavoriteIds) {}
    public record Save(String name, int revision, List<Item> items) {}
    public record FavoriteSave(String scope, String projectId, Boolean selected) {}
    public record FavoriteState(String bundleId, String scope, String projectId, boolean selected) {}
    public record RenderSave(String clientChangeId, int bundleRevision, String model, String prompt, String style, String angle, String lighting) {}
    public record RenderState(String renderId, String bundleId, int bundleRevision, String status, String clientChangeId,
                              String prompt, String style, String angle, String lighting, String imageUrl,
                              String errorMessage, boolean stale, java.time.LocalDateTime updatedAt) {}
    public record Apply(String zoneId, Integer revision, String schemeToken, boolean automatic, List<Item> items) {}
}
