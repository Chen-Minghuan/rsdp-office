package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record SpaceStructureDto(String projectId, List<Floor> floors) {
    public record Floor(String floorId, String floorName, Integer sortOrder,
                        List<Zone> zones, List<Space> ungroupedSpaces, String spaceMode) {
        public Floor(String floorId, String floorName, Integer sortOrder,
                     List<Zone> zones, List<Space> ungroupedSpaces) {
            this(floorId, floorName, sortOrder, zones, ungroupedSpaces, null);
        }
    }

    public record Zone(String zoneId, String name, String color, Integer sortOrder,
                       List<Space> spaces) {
    }

    public record Space(String spaceId, String name, Integer sortOrder, String canvasZoneId) {
    }
}
