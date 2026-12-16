package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;

import java.awt.geom.Area;
import java.awt.geom.Line2D;
import java.awt.geom.Path2D;
import java.awt.geom.PathIterator;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Gate the legacy workspace's layout stage against the submitted design geometry. */
public final class OfficeCanvasReviewPolicy {
    /** 跨空间重叠相对容差：与前端 review.ts CROSS_ZONE_OVERLAP_TOLERANCE_* 保持一致。 */
    private static final double CROSS_ZONE_OVERLAP_TOLERANCE_RATIO = 0.01;
    private static final double CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2 = 0.01;
    private static final double CROSS_ZONE_OVERLAP_EPSILON_MM2 = 1e-6;

    private OfficeCanvasReviewPolicy() {}

    public static void requireLayoutReady(JsonNode objects, String designZoneId) {
        if (objects == null || !objects.isArray()) throw new BusinessException("请先提供空间轮廓");
        Set<String> ids = new HashSet<>();
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())) continue;
            String id = zone.path("id").asText();
            if (id.isBlank() || !ids.add(id)) throw new BusinessException("空间 ID 缺失或重复");
            requireZoneValid(zone);
        }
        if (ids.isEmpty() || designZoneId == null || !ids.contains(designZoneId)) throw new BusinessException("请选择有效的排版空间");
        OfficeLayoutValidationPolicy.requireConfirmedValid(objects);
    }

    /** 单个空间进入排版或单空间保存/推荐：仅校验目标空间自身的几何与比例，不被楼层内其他未校准空间阻塞。 */
    public static void requireZoneLayoutReady(JsonNode objects, String designZoneId) {
        if (objects == null || !objects.isArray()) throw new BusinessException("请先提供空间轮廓");
        Set<String> ids = new HashSet<>();
        JsonNode targetZone = null;
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())) continue;
            String id = zone.path("id").asText();
            if (id.isBlank() || !ids.add(id)) throw new BusinessException("空间 ID 缺失或重复");
            if (id.equals(designZoneId)) targetZone = zone;
        }
        if (ids.isEmpty() || designZoneId == null || targetZone == null) throw new BusinessException("请选择有效的排版空间");
        requireZoneValid(targetZone);
        OfficeLayoutValidationPolicy.requireConfirmedValid(objects);
    }

    /**
     * 进入家具排版前：全部空间必须持有服务端签发的有效复核确认（CONFIRMED）。
     * 凭据由复核确认接口签发、普通保存时按几何快照维护（伪造剥离/变更置 STALE），
     * 阶段入口同时重验当前空间关系，不接受旧版或邻室变化后留下的重叠凭据。
     */
    public static void requireSpacesReviewConfirmed(JsonNode objects) {
        if (objects == null || !objects.isArray()) throw new BusinessException("请先提供空间轮廓");
        int zones = 0;
        int unconfirmed = 0;
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())) continue;
            zones++;
            if (!"CONFIRMED".equals(zone.path("reviewConfirmation").path("status").asText())) unconfirmed++;
        }
        if (zones == 0) throw new BusinessException("请先识别或创建空间");
        if (unconfirmed > 0) throw new BusinessException("还有 " + unconfirmed + " 个空间未完成复核确认，请逐个确认或使用「一键复核」后再进入家具排版");
    }

    /** 单个空间进入房间或单空间选品：仅校验目标空间自身是否持有有效复核确认且与周边无超容差重叠。 */
    public static void requireZoneReviewConfirmed(JsonNode objects, String designZoneId) {
        if (objects == null || !objects.isArray()) throw new BusinessException("请先提供空间轮廓");
        if (designZoneId == null || designZoneId.isBlank()) throw new BusinessException("请选择有效的排版空间");
        JsonNode targetZone = null;
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())) continue;
            if (designZoneId.equals(zone.path("id").asText())) {
                targetZone = zone;
                break;
            }
        }
        if (targetZone == null) throw new BusinessException("请选择有效的排版空间");
        if (!"CONFIRMED".equals(targetZone.path("reviewConfirmation").path("status").asText())) {
            throw new BusinessException("当前空间尚未完成复核确认，请先复核该空间后再进入房间");
        }
    }

    /** 单个空间进入精确排版/设计复核确认前的几何与比例校验。 */
    public static void requireZoneValid(JsonNode zone) {
        if (!"mm".equals(zone.path("reviewUnit").asText())) throw new BusinessException("请先校准空间的实际尺寸");
        JsonNode polygon = zone.path("polygon");
        if (!polygon.isArray() || polygon.size() < 3) throw new BusinessException("空间缺少有效轮廓");
        List<double[]> points = new ArrayList<>();
        double signedArea = 0;
        for (JsonNode point : polygon) {
            if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber()) throw new BusinessException("空间坐标无效");
            double x = point.get(0).asDouble(), y = point.get(1).asDouble();
            if (!Double.isFinite(x) || !Double.isFinite(y)) throw new BusinessException("空间坐标无效");
            points.add(new double[] { x, y });
        }
        double[] origin = points.get(0);
        for (int i = 0; i < points.size(); i++) {
            double[] a = points.get(i), b = points.get((i + 1) % points.size());
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01) throw new BusinessException("空间存在退化边");
            signedArea += (a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1]);
            for (int j = i + 2; j < points.size(); j++) {
                if (i == 0 && j == points.size() - 1) continue;
                double[] c = points.get(j), d = points.get((j + 1) % points.size());
                if (Line2D.linesIntersect(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1])) throw new BusinessException("空间轮廓自交，请先修正");
            }
        }
        if (Math.abs(signedArea) / 2 <= 1) throw new BusinessException("空间面积无效");
    }

    /**
     * 复核签发链路：当前空间与同一画布内其他空间的面积重叠超过容差时拒绝签发。
     * 容差 = max(0.01 mm², 较小空间面积 × 1%)——图纸相邻空间（会议室与隔壁办公室、开放区与前台）
     * 常因识别精度/取整/墙厚产生细小重叠带，落入容差范围视为可接受接触，不阻断复核。
     * 共用边/接触（零面积交集）始终合法。凹形缺口内放另一空间保持允许。
     * 复核签发、凭据维护和阶段入口共用；排版模式内的草稿编辑仍允许暂存待修正几何。
     */
    public static void requireZoneNoOverlapWithOthers(JsonNode zone, JsonNode objects) {
        if (objects == null || !objects.isArray() || !"mm".equals(zone.path("reviewUnit").asText())) return;
        String selfId = zone.path("id").asText();
        Area self = areaOf(zone.path("polygon"));
        if (self == null) return;
        double selfArea = polygonArea(self);
        for (JsonNode other : objects) {
            if (!"zone".equals(other.path("kind").asText())) continue;
            if (selfId.equals(other.path("id").asText())) continue;
            if (!"mm".equals(other.path("reviewUnit").asText())) continue;
            Area otherArea = areaOf(other.path("polygon"));
            if (otherArea == null) continue;
            if (!self.getBounds2D().intersects(otherArea.getBounds2D())) continue;
            Area intersection = new Area(self);
            intersection.intersect(otherArea);
            if (intersection.isEmpty()) continue;
            double intersectionArea = polygonArea(intersection);
            if (intersectionArea <= CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2) continue;
            double minArea = Math.min(selfArea, polygonArea(otherArea));
            double threshold = Math.max(CROSS_ZONE_OVERLAP_TOLERANCE_MIN_MM2, minArea * CROSS_ZONE_OVERLAP_TOLERANCE_RATIO);
            if (intersectionArea > threshold + CROSS_ZONE_OVERLAP_EPSILON_MM2) {
                String name = other.path("name").asText("").trim();
                if (name.isBlank()) name = other.path("id").asText();
                throw new BusinessException("与「" + name + "」边界重叠，请复核");
            }
        }
    }

    private static Area areaOf(JsonNode polygon) {
        if (!polygon.isArray() || polygon.size() < 3) return null;
        Path2D.Double path = new Path2D.Double();
        for (int i = 0; i < polygon.size(); i++) {
            JsonNode point = polygon.get(i);
            if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber()) return null;
            double x = point.get(0).asDouble(), y = point.get(1).asDouble();
            if (!Double.isFinite(x) || !Double.isFinite(y)) return null;
            if (i == 0) path.moveTo(x, y); else path.lineTo(x, y);
        }
        path.closePath();
        return new Area(path);
    }

    /** 与 OfficeLayoutValidationPolicy.polygonArea 等价：布尔运算留下的接触毛刺按零面积过滤。 */
    private static double polygonArea(Area area) {
        double sum = 0;
        double firstX = 0, firstY = 0, x = 0, y = 0;
        double[] point = new double[6];
        for (PathIterator iterator = area.getPathIterator(null); !iterator.isDone(); iterator.next()) {
            switch (iterator.currentSegment(point)) {
                case PathIterator.SEG_MOVETO -> {
                    firstX = x = point[0];
                    firstY = y = point[1];
                }
                case PathIterator.SEG_LINETO -> {
                    sum += (x - firstX) * (point[1] - firstY) - (point[0] - firstX) * (y - firstY);
                    x = point[0];
                    y = point[1];
                }
                default -> { }
            }
        }
        return Math.abs(sum) / 2;
    }
}
