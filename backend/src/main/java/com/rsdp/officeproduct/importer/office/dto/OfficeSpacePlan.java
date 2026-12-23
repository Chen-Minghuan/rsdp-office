package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public final class OfficeSpacePlan {

    private OfficeSpacePlan() {}

    public enum Kind { REGION, ROOM }

    public record Node(String id, Kind kind, String name, String parentId, String standardUse, String canvasSpaceId) {}

    public record CanvasSpace(String id, String name) {}

    public record Floor(String floorId, int revision, List<Node> nodes, List<CanvasSpace> canvasSpaces) {}

    public record FloorChange(String floorId, Integer revision, List<Node> nodes) {}

    public record Update(List<FloorChange> floors) {}
}
