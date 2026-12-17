package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.spatial.SpatialObstacle;

import java.awt.geom.Point2D;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

final class OfficeOpeningGeometry {
    // 与前端 obstacles.ts 的毫米长度契约一致。容差仅用于浮点投影。
    static final int MIN_DOOR_OPENING_LENGTH_MM = 10;
    private static final double LENGTH_TOLERANCE_MM = 1e-6;

    private OfficeOpeningGeometry() { }

    static boolean validDoorOpeningLength(double lengthMm) {
        return Double.isFinite(lengthMm) && lengthMm >= MIN_DOOR_OPENING_LENGTH_MM - LENGTH_TOLERANCE_MM;
    }

    /** 从毫米标注带读取墙面中心线，并转成画布 Y 向下的坐标。 */
    static List<Point2D.Double> wallLine(JsonNode ring) {
        if (!ring.isArray() || ring.size() != 4) return List.of();
        var points = new ArrayList<Point2D.Double>(4);
        for (JsonNode point : ring) {
            if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber()) return List.of();
            double x = point.get(0).asDouble(), y = point.get(1).asDouble();
            if (!Double.isFinite(x) || !Double.isFinite(y)) return List.of();
            points.add(new Point2D.Double(x, -y));
        }
        var a = points.get(0);
        var b = points.get(1);
        var c = points.get(2);
        var d = points.get(3);
        return a.distance(b) >= b.distance(c) ? List.of(midpoint(a, d), midpoint(b, c)) : List.of(midpoint(a, b), midpoint(c, d));
    }

    static void requireValidDoorOpeningEdits(JsonNode previousObjects, JsonNode objects) {
        var previous = doorOpeningRings(previousObjects);
        doorOpeningRings(objects).forEach((key, ring) -> {
            // 兼容已保存的旧短门洞，允许保存其他改动或将该门洞删除、修正。
            if (OfficeSpaceReviewSupport.jsonEquivalent(previous.get(key), ring) && previous.containsKey(key)) return;
            var line = wallLine(ring);
            if (line.size() != 2 || !validDoorOpeningLength(line.get(0).distance(line.get(1)))) {
                throw new BusinessException("门洞长度不能小于 " + MIN_DOOR_OPENING_LENGTH_MM + " mm");
            }
        });
    }

    private static Map<OpeningKey, JsonNode> doorOpeningRings(JsonNode objects) {
        var result = new HashMap<OpeningKey, JsonNode>();
        for (JsonNode room : objects) {
            if (!"zone".equals(room.path("kind").asText())) continue;
            for (JsonNode obstacle : room.path("obstacles")) {
                if (!SpatialObstacle.KIND_DOOR_OPENING.equals(obstacle.path("kind").asText())) continue;
                var key = new OpeningKey(room.path("id").asText(), obstacle.path("obstacleId").asText());
                result.put(key, obstacle.path("geometry").path("outer"));
            }
        }
        return result;
    }

    private static Point2D.Double midpoint(Point2D.Double a, Point2D.Double b) {
        return new Point2D.Double((a.x + b.x) / 2, (a.y + b.y) / 2);
    }

    private record OpeningKey(String roomId, String obstacleId) { }
}
