package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record SpaceStructureDraftDto(List<Floor> floors) {
    public record Floor(String floorName, List<Zone> zones, List<String> ungroupedSpaces) {
    }

    public record Zone(String name, String color, List<String> spaces) {
    }
}
