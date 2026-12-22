package com.rsdp.officeproduct.importer.office.dto;

import java.math.BigDecimal;
import java.util.List;

public final class OfficeProductCanvasDtos {
    private OfficeProductCanvasDtos() {}

    public record Blocker(String code, String message) {}

    public record Scheme(String activeSlot, String confirmedSlot, boolean confirmed, List<String> slots) {}

    public record Furniture(String id, String label, double x, double y, double w, double h, double rotation,
                            boolean layoutConfirmed, String productId, String productName, String variantName,
                            BigDecimal price, String imageUrl) {}

    public record Context(String projectId, String projectName, String floorId, String floorName,
                          String zoneId, String zoneName, Integer revision, String schemeToken,
                          Scheme scheme, boolean readOnly, boolean reviewConfirmed, boolean layoutConfirmed,
                          Blocker blocker, boolean canFormalSelect, List<Furniture> furniture) {}
}
