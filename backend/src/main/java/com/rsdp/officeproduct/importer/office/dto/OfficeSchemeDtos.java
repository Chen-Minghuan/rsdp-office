package com.rsdp.officeproduct.importer.office.dto;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

public final class OfficeSchemeDtos {
    private OfficeSchemeDtos() {}

    public record Change(String zoneId, Integer revision, String schemeToken, String targetSlot) {}
    /** confirmedSlot 为 null 表示尚未确认使用哪个方案；确认后只能等于 activeSlot（确认期间 activate 被拒绝）。slots 为已创建的方案槽（按 A/B/C 顺序）。 */
    public record State(String activeSlot, boolean alternativeSaved, String confirmedSlot, List<String> slots) {
        public State(String activeSlot, boolean alternativeSaved, String confirmedSlot) {
            this(activeSlot, alternativeSaved, confirmedSlot,
                alternativeSaved ? List.of("A", "B") : List.of(activeSlot == null ? "A" : activeSlot));
        }
    }
    public record Result(CanvasDto canvas, List<CartItemDto> cart, State scheme) {}
    public record Preview(String zoneId, Integer revision, List<OfficeProductBundleDtos.Item> items,
                          List<Assignment> assignments, List<Excluded> excluded) {}
    public record Assignment(String moduleId, String moduleLabel, String rspuId, String variantId,
                             String productName, String variantName) {}
    public record Excluded(String rspuId, String variantId, int quantity, String reason) {}
    public record TargetPreviewRequest(String zoneId, Integer revision, String schemeToken,
                                       String rspuId, String variantId, List<String> targetIds) {}
    public record TargetPreview(String zoneId, Integer revision, String rspuId, String variantId,
                                String productName, String variantName, BigDecimal productWidthMm,
                                BigDecimal productDepthMm, List<ProductTarget> targets) {}
    public record ProductTarget(String moduleId, String moduleLabel, BigDecimal widthMm, BigDecimal depthMm,
                                String targetCategory, boolean waiting, boolean compatible, String reason,
                                BigDecimal minWidthMm, BigDecimal maxWidthMm,
                                BigDecimal minDepthMm, BigDecimal maxDepthMm, String groupKey) {}
    /** 方案对比用的家具摘要：label/productName 可空，w/h 为画布毫米尺寸。 */
    public record SlotFurniture(String id, String label, String productName, int w, int h) {}
    /** active 为当前激活槽（画布）家具，inactive 为最早保存的另一槽家具；bySlot 包含所有已创建槽（A/B/C）的家具摘要。 */
    public record Slots(String activeSlot, List<SlotFurniture> active, List<SlotFurniture> inactive,
                        Map<String, List<SlotFurniture>> bySlot) {}
}
