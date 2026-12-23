package com.rsdp.officeproduct.importer.office.dto;

public record OfficeSpaceCategory(String name, String generation, boolean available, String color) {
    public record Change(String name) {}
    public record Rename(String name, String newName) {}
}
