package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

record RenderFurnitureOrientation(String meaning, List<Double> bearings, boolean mirroredX) {
    private static final String AXIS = "布局轴向";
    private static final String[] DIRECTIONS = {"上", "右上", "右", "右下", "下", "左下", "左", "左上"};

    static RenderFurnitureOrientation from(JsonNode source) {
        var snapshot = source.path("moduleSnapshot");
        String template = snapshot.path("glyphTemplateId").asText("");
        if (template.isBlank()) template = source.path("furnitureTemplateId").asText("");
        template = template.replaceFirst("-desk-only$", "");
        String kind = snapshot.path("kind").asText("");
        if (kind.isBlank()) kind = templateKind(template);
        if (template.equals("counter-l")) kind = "counter";
        return switch (kind) {
            case "chair" -> oriented(source, "正面朝", template.equals("chair-meeting-mid-back") ? 180 : 0);
            case "sofa" -> oriented(source, "正面朝", 0);
            case "cabinet" -> oriented(source, "柜门或抽屉朝", 0);
            case "counter" -> oriented(source, "接待面朝", 0);
            case "desk", "l-desk", "rounded-l-desk", "u-desk" -> oriented(source, "坐人侧朝", 180);
            case "pair-desk", "four-desk" -> template.equals("desk-l-pair") && source.path("w").asDouble() > source.path("h").asDouble()
                ? oriented(source, "两席坐人侧均朝", 180) : oriented(source, "坐人侧朝", 0, 180);
            case "y-desk" -> {
                double root = Math.sqrt(3);
                double scaleX = source.path("w").asDouble() / (1000 * root + 600);
                double scaleY = source.path("h").asDouble() / (1500 + 300 * root);
                double notch = Math.toDegrees(Math.atan2(root * scaleX, scaleY));
                yield oriented(source, "坐人侧朝", notch, 180, -notch);
            }
            default -> oriented(source, AXIS, 90);
        };
    }

    private static String templateKind(String template) {
        return switch (template) {
            case "desk-pair", "desk-l-pair" -> "pair-desk";
            case "desk-four-hidden", "desk-four-open" -> "four-desk";
            case "desk-y" -> "y-desk";
            default -> template.split("-", 2)[0];
        };
    }

    private static RenderFurnitureOrientation oriented(JsonNode source, String meaning, double... local) {
        boolean mirrorX = source.path("mirrorX").asBoolean(), mirrorY = source.path("mirrorY").asBoolean();
        double rotation = source.path("rotation").asDouble();
        var angles = Arrays.stream(local).map(angle -> {
            if (mirrorX) angle = -angle;
            if (mirrorY) angle = 180 - angle;
            return (angle + rotation + 720) % 360;
        }).boxed().toList();
        return new RenderFurnitureOrientation(meaning, angles, mirrorX);
    }

    boolean axisOnly() { return AXIS.equals(meaning); }

    String description() {
        String directions = bearings.stream().map(RenderFurnitureOrientation::direction).collect(Collectors.joining("、"));
        if (axisOnly()) directions += "—" + direction((bearings.getFirst() + 180) % 360) + "（不指定正面）";
        return meaning + directions + (mirroredX ? "，保持左右镜像" : "");
    }

    private static String direction(double angle) {
        var degrees = BigDecimal.valueOf(angle).setScale(6, RoundingMode.HALF_UP).stripTrailingZeros();
        return DIRECTIONS[(int)Math.round(angle / 45) % 8] + "（" + degrees.toPlainString() + "°）";
    }
}
