package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** The same plan-view contours and 0.001 mm contact tolerance as meetingFurnitureCollision.ts. */
final class OfficeMeetingFootprint {
    private static final Set<String> ROUND_TABLES = Set.of("table-conference-ring", "table-meeting-round",
        "table-meeting-round-two", "table-conference-round", "table-dining-round", "coffee-round");

    private OfficeMeetingFootprint() {}

    record Point(double x, double y) {}

    static boolean usesMeetingGeometry(JsonNode item) {
        String id = glyphId(item);
        return id.startsWith("chair-meeting-") || id.startsWith("table-meeting-") || id.startsWith("table-conference-") || ROUND_TABLES.contains(id);
    }

    static String glyphId(JsonNode item) {
        String glyph = item.path("moduleSnapshot").path("glyphTemplateId").asText();
        return glyph.isEmpty() ? item.path("furnitureTemplateId").asText() : glyph;
    }

    static List<List<Point>> parts(JsonNode item, List<List<Point>> blocks) {
        if (blocks.size() > 1) return blocks;
        String id = glyphId(item);
        double w = item.path("w").asDouble(), h = item.path("h").asDouble();
        double x = item.path("x").asDouble(), y = item.path("y").asDouble();
        double radians = Math.toRadians(item.path("rotation").asDouble());
        double sin = Math.sin(radians), cos = Math.cos(radians);
        List<List<Point>> local;
        if ("table-meeting-video-v".equals(id)) {
            local = List.of(
                List.of(new Point(0, h * 0.162), new Point(w * 0.093, 0), new Point(w / 2, h * 0.677), new Point(w / 2, h)),
                List.of(new Point(w / 2, h), new Point(w / 2, h * 0.677), new Point(w * 0.907, 0), new Point(w, h * 0.162)));
        } else if ("table-conference-racetrack".equals(id) && w > h) {
            local = List.of(curvedOutline(h / 2, h / 2, w - h));
        } else if (ROUND_TABLES.contains(id)) {
            local = List.of(curvedOutline(w / 2, h / 2, 0));
        } else {
            return blocks;
        }
        int mirrorX = item.path("mirrorX").asBoolean() ? -1 : 1;
        int mirrorY = item.path("mirrorY").asBoolean() ? -1 : 1;
        return local.stream().map(part -> part.stream().map(p -> {
            double dx = (p.x - w / 2) * mirrorX;
            double dy = (p.y - h / 2) * mirrorY;
            return new Point(x + w / 2 + dx * cos - dy * sin, y + h / 2 + dx * sin + dy * cos);
        }).toList()).toList();
    }

    private static List<Point> curvedOutline(double rx, double ry, double run) {
        List<Point> points = new ArrayList<>(48);
        int start = run > 0 ? -12 : 0;
        double scale = 1 / Math.cos(Math.PI / 48);
        for (int i = start; i < start + 48; i++) {
            double angle = (i + 0.5) * Math.PI / 24;
            points.add(new Point(rx + (i < 12 ? run : 0) + rx * Math.cos(angle) * scale, ry + ry * Math.sin(angle) * scale));
        }
        return points;
    }

    static boolean intersects(List<List<Point>> a, List<List<Point>> b, double gap) {
        for (List<Point> first : a) for (List<Point> second : b) {
            if (!separated(first, second, gap) && !separated(second, first, gap)) return true;
        }
        return false;
    }

    private static boolean separated(List<Point> a, List<Point> b, double gap) {
        for (int i = 0; i < a.size(); i++) {
            Point p = a.get(i), q = a.get((i + 1) % a.size());
            double length = Math.hypot(q.x - p.x, q.y - p.y);
            if (length < 0.001) continue;
            double nx = (p.y - q.y) / length, ny = (q.x - p.x) / length;
            double[] pa = extent(a, nx, ny), pb = extent(b, nx, ny);
            if (Math.min(pa[1], pb[1]) <= Math.max(pa[0], pb[0]) - gap + 0.001) return true;
        }
        return false;
    }

    private static double[] extent(List<Point> points, double nx, double ny) {
        double min = Double.POSITIVE_INFINITY, max = Double.NEGATIVE_INFINITY;
        for (Point p : points) {
            double value = p.x * nx + p.y * ny;
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
        return new double[] {min, max};
    }
}
