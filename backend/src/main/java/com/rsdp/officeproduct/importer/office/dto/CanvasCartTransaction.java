package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record CanvasCartTransaction(SaveCanvasRequest canvas, List<CartItemDto> previousCart, List<CartItemDto> cart) {
    public record StructureSpace(String spaceId, String zoneId, String name, Integer sortOrder,
                                 String canvasZoneId, String functionalZone) {}

    public record StructureRestore(List<StructureSpace> expectedSpaces, List<StructureSpace> spaces) {}

    public record StructureChange(List<StructureSpace> previousSpaces, List<StructureSpace> currentSpaces) {}

    public record Result(CanvasDto canvas, List<CartItemDto> cart, StructureChange structureChange) {
        public Result(CanvasDto canvas, List<CartItemDto> cart) {
            this(canvas, cart, null);
        }
    }
}
