package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;

import java.awt.geom.Rectangle2D;
import java.util.List;

/** 未旋转、未镜像的 L 型对桌台面，与前端 lPairDeskGeometry 使用相同毫米规则。 */
final class LPairDeskGeometry {
    private static final String DESK_ONLY_SUFFIX = "-desk-only";

    private LPairDeskGeometry() {}

    static boolean matches(JsonNode item) {
        String template = item.path("moduleSnapshot").path("glyphTemplateId").asText("");
        if (template.isBlank()) template = item.path("furnitureTemplateId").asText("");
        return "desk-l-pair".equals(template) || ("desk-l-pair" + DESK_ONLY_SUFFIX).equals(template);
    }

    static List<Rectangle2D.Double> blocks(JsonNode item, double width, double depth) {
        boolean horizontal = width > depth;
        double halfDepth = depth / 2;
        double rawWing = item.path("wingWidthMm").isNumber() ? item.path("wingWidthMm").asDouble() : 550;
        double wing = horizontal ? Math.min(rawWing, Math.min(width / 4, halfDepth)) : Math.min(rawWing, Math.min(width / 2, depth / 4));
        double desktopDepth = Math.min((horizontal ? depth : halfDepth) * 0.48, 650);
        if (!(wing > 0 && desktopDepth > 0)) {
            return List.of(new Rectangle2D.Double(0, 0, width, depth));
        }
        if (horizontal) {
            return List.of(new Rectangle2D.Double(0, 0, width, desktopDepth),
                new Rectangle2D.Double(width / 2 - wing, desktopDepth, wing * 2, depth - desktopDepth));
        }
        return List.of(new Rectangle2D.Double(0, 0, wing, depth),
            new Rectangle2D.Double(wing, halfDepth - desktopDepth, width - wing, desktopDepth * 2));
    }
}
