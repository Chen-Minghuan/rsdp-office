package com.rsdp.officeproduct.importer.office.dto;

public record ModuleStyleRecommendationRequest(ModuleRecommendationRequest layout, SeatStyle seatStyle,
                                                String description) {
    public enum SeatStyle { MESH_BACK, MOLDED_SHELL, UPHOLSTERED }
}
