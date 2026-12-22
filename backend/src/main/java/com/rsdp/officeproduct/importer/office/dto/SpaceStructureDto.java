package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record SpaceStructureDto(String projectId, Integer revision, List<Floor> floors,
                                List<String> deletedFloorIds, List<String> deletedZoneIds, List<String> deletedSpaceIds,
                                List<String> newFunctionalZones) {
    public SpaceStructureDto(String projectId, Integer revision, List<Floor> floors,
                             List<String> deletedFloorIds, List<String> deletedZoneIds, List<String> deletedSpaceIds) {
        this(projectId, revision, floors, deletedFloorIds, deletedZoneIds, deletedSpaceIds, List.of());
    }
    public SpaceStructureDto(String projectId, List<Floor> floors) {
        this(projectId, 0, floors, List.of(), List.of(), List.of());
    }

    public SpaceStructureDto(String projectId, Integer revision, List<Floor> floors) {
        this(projectId, revision, floors, List.of(), List.of(), List.of());
    }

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

    public record Space(String spaceId, String name, Integer sortOrder, String canvasZoneId, String functionalZone,
                        String functionalZoneGeneration) {
        public Space(String spaceId, String name, Integer sortOrder, String canvasZoneId, String functionalZone) {
            this(spaceId, name, sortOrder, canvasZoneId, functionalZone, null);
        }
        public Space(String spaceId, String name, Integer sortOrder, String canvasZoneId) {
            this(spaceId, name, sortOrder, canvasZoneId, null);
        }
    }
}
