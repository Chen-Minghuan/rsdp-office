package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;

import java.util.Iterator;
import java.util.Map;

/**
 * 设计复核确认的快照比对工具（V1.1 简化方案）：
 * 确认时服务端保存空间影响布局字段的快照，之后保存时比较去除绝对原点后的复核几何；
 * 整体平移保持确认，轮廓、面积、用途或比例不一致即置 STALE。
 * 快照只由服务端生成与比对，前端不解析。
 */
public final class OfficeSpaceReviewSupport {

    /** 方案与排版快照依赖毫米几何、比例、用途和建筑约束。 */
    private static final String[] SNAPSHOT_FIELDS = {
        "id", "zoneType", "reviewUnit", "mmPerSourceUnit",
        "actualWidthMm", "actualDepthMm", "polygon", "x", "y", "w", "h", "obstacles",
    };

    private OfficeSpaceReviewSupport() {}

    /** 重新核验楼层关系；读取时仅投影，保存/批量复核时随正常画布修订落盘。 */
    public static boolean invalidateOverlappingConfirmations(JsonNode objects) {
        boolean changed = false;
        if (objects == null || !objects.isArray()) return false;
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())
                || !"CONFIRMED".equals(zone.path("reviewConfirmation").path("status").asText())) continue;
            try {
                OfficeCanvasReviewPolicy.requireZoneNoOverlapWithOthers(zone, objects);
            } catch (BusinessException overlap) {
                ((ObjectNode) zone.path("reviewConfirmation")).put("status", "STALE");
                changed = true;
            }
        }
        return changed;
    }

    public static ObjectNode snapshot(ObjectMapper mapper, JsonNode zone) {
        ObjectNode snapshot = mapper.createObjectNode();
        for (String field : SNAPSHOT_FIELDS) {
            JsonNode value = zone.get(field);
            if (value != null && !value.isNull()) {
                snapshot.set(field, value.deepCopy());
            }
        }
        return snapshot;
    }

    /** 空间复核凭据只绑定房间轮廓、用途和比例。 */
    public static ObjectNode reviewSnapshot(ObjectMapper mapper, JsonNode zone) {
        return withoutObstacles(snapshot(mapper, zone));
    }

    /** 兼容旧版含建筑标注的复核凭据。 */
    public static JsonNode normalizeReviewGeometry(JsonNode geometry) {
        return geometry instanceof ObjectNode object && object.has("obstacles")
            ? withoutObstacles(object.deepCopy()) : geometry;
    }

    private static ObjectNode withoutObstacles(ObjectNode geometry) {
        geometry.remove("obstacles");
        return geometry;
    }

    /** 复核几何允许整体平移；轮廓、面积、用途或比例变化仍会失效。 */
    public static boolean reviewGeometryEquivalent(JsonNode current, JsonNode confirmed) {
        return jsonEquivalent(reviewShape(normalizeReviewGeometry(current)), reviewShape(normalizeReviewGeometry(confirmed)), 1e-6);
    }

    /** 去掉绝对原点，并把多边形转换成相对首顶点的坐标；快照本身仍保留完整世界坐标。 */
    private static JsonNode reviewShape(JsonNode geometry) {
        if (!(geometry instanceof ObjectNode object)) return geometry;
        ObjectNode normalized = object.deepCopy();
        normalized.remove("x");
        normalized.remove("y");
        JsonNode polygon = normalized.path("polygon");
        if (!polygon.isArray() || polygon.size() == 0 || !isPoint(polygon.get(0))) return normalized;
        double originX = polygon.get(0).get(0).doubleValue();
        double originY = polygon.get(0).get(1).doubleValue();
        ArrayNode translated = normalized.arrayNode();
        for (JsonNode point : polygon) {
            if (!isPoint(point)) return normalized;
            ArrayNode relative = normalized.arrayNode();
            relative.add(point.get(0).doubleValue() - originX);
            relative.add(point.get(1).doubleValue() - originY);
            translated.add(relative);
        }
        normalized.set("polygon", translated);
        return normalized;
    }

    private static boolean isPoint(JsonNode point) {
        return point != null && point.isArray() && point.size() >= 2
            && point.get(0).isNumber() && point.get(1).isNumber();
    }

    /** 深度等价：数值按 double 比较（1200 与 1200.0 视为相同），数组按顺序，对象按字段集合。 */
    public static boolean jsonEquivalent(JsonNode a, JsonNode b) {
        return jsonEquivalent(a, b, 0.0);
    }

    private static boolean jsonEquivalent(JsonNode a, JsonNode b, double tolerance) {
        if (a == null || a.isMissingNode() || a.isNull()) {
            return b == null || b.isMissingNode() || b.isNull();
        }
        if (b == null || b.isMissingNode() || b.isNull()) {
            return false;
        }
        if (a.isNumber() && b.isNumber()) {
            return tolerance == 0.0
                ? Double.compare(a.doubleValue(), b.doubleValue()) == 0
                : Math.abs(a.doubleValue() - b.doubleValue()) <= tolerance;
        }
        if (a.isArray() && b.isArray()) {
            if (a.size() != b.size()) {
                return false;
            }
            for (int i = 0; i < a.size(); i++) {
                if (!jsonEquivalent(a.get(i), b.get(i), tolerance)) {
                    return false;
                }
            }
            return true;
        }
        if (a.isObject() && b.isObject()) {
            if (a.size() != b.size()) {
                return false;
            }
            Iterator<Map.Entry<String, JsonNode>> fields = a.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> entry = fields.next();
                if (!jsonEquivalent(entry.getValue(), b.get(entry.getKey()), tolerance)) {
                    return false;
                }
            }
            return true;
        }
        return a.equals(b);
    }
}
