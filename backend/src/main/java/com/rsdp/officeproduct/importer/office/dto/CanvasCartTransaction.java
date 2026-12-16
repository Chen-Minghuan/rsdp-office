package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record CanvasCartTransaction(SaveCanvasRequest canvas, List<CartItemDto> previousCart, List<CartItemDto> cart) {
    public record Result(CanvasDto canvas, List<CartItemDto> cart) {}
}
