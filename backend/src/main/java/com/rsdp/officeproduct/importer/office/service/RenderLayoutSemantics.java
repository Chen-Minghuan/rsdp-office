package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.office.service.RenderSpatialControl.FurnitureControl;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.stream.Collectors;

final class RenderLayoutSemantics {
    private static final double ALIGNMENT_MM = 1;
    private static final double EPSILON_MM = 1e-8;
    private RenderLayoutSemantics() {}

    private record Local(FurnitureControl seat, double along, double across) {}
    private record Table(FurnitureControl item, double cosine, double sine, double halfLength, double halfDepth) {
        static Table of(FurnitureControl item) {
            double angle = Math.toRadians(rotation(item) + (item.widthMm() < item.depthMm() ? 90 : 0));
            return new Table(item, Math.cos(angle), Math.sin(angle), Math.max(item.widthMm(), item.depthMm()) / 2,
                Math.min(item.widthMm(), item.depthMm()) / 2);
        }

        Local local(FurnitureControl seat) {
            double deltaX = seat.centerXmm() - item.centerXmm(), deltaY = seat.centerYmm() - item.centerYmm();
            return new Local(seat, deltaX * cosine + deltaY * sine, -deltaX * sine + deltaY * cosine);
        }

        boolean near(Local local) {
            double excess = Math.max(Math.abs(local.along()) - halfLength, Math.abs(local.across()) - halfDepth);
            return excess > 0 && excess <= Math.max(local.seat().widthMm(), local.seat().depthMm());
        }

        boolean side(Local local) { return Math.abs(local.along()) < halfLength && Math.abs(local.across()) > halfDepth; }
        boolean end(Local local) { return Math.abs(local.across()) < halfDepth && Math.abs(local.along()) > halfLength; }
    }

    static ArrayNode manifest(RenderSpatialControl.Prepared spatial) {
        var result = JsonNodeFactory.instance.arrayNode();
        var tables = spatial.furniture().stream().filter(RenderLayoutSemantics::table).map(Table::of).toList();
        var seats = spatial.furniture().stream().filter(RenderLayoutSemantics::seat).toList();
        var covered = new HashSet<String>();
        for (var table : tables) {
            var locals = seats.stream().map(table::local).filter(table::near)
                .filter(local -> unambiguous(table, local, tables, seats)).toList();
            var sides = locals.stream().filter(table::side).sorted(Comparator.comparingDouble(Local::along)).toList();
            var first = sides.stream().filter(local -> local.across() < 0).toList();
            var second = sides.stream().filter(local -> local.across() > 0).toList();
            if (straight(first) && straight(second)) {
                boolean aligned = first.size() == second.size();
                for (int index = 0; aligned && index < first.size(); index++) {
                    aligned = within(first.get(index).along() - second.get(index).along());
                }
                var summary = fact("TWO_ROWS", "两排均与" + table.item().referenceId() + "的长边平行，"
                    + (aligned ? "对应座椅沿长轴对齐。" : "保留原有错位或数量差异，不强制对齐。"))
                    .put("primaryF", table.item().referenceId()).put("aligned", aligned);
                var participants = summary.putArray("participants");
                sides.forEach(local -> participants.add(local.seat().referenceId()));
                result.add(summary);
            }
            for (var row : List.of(first, second)) {
                if (!straight(row)) continue;
                result.add(rowFact(table, row));
                row.forEach(local -> covered.add(local.seat().referenceId()));
            }
            for (var local : locals) {
                if (!table.end(local)) continue;
                result.add(headFact(table, local));
                covered.add(local.seat().referenceId());
            }
        }
        double left = spatial.room().worldPolygon().stream().mapToDouble(point -> point.x).min().orElseThrow();
        double top = spatial.room().worldPolygon().stream().mapToDouble(point -> point.y).min().orElseThrow();
        for (var seat : seats) {
            if (covered.contains(seat.referenceId())) continue;
            result.add(fact("SEAT_POSITION", seat.referenceId() + "中心相对房间平面外框左上角向右"
                + number(seat.centerXmm() - left) + "mm、向下" + number(seat.centerYmm() - top)
                + "mm，保留原偏移及布局旋转" + number(rotation(seat)) + "°。").put("furnitureRef", seat.referenceId()));
        }
        if (result.isEmpty()) result.add(fact("FALLBACK", fallback("参考图")));
        return result;
    }

    private static boolean unambiguous(Table table, Local local, List<Table> tables, List<FurnitureControl> seats) {
        if (!table.side(local) && !table.end(local)) return false;
        var seat = local.seat();
        boolean unique = false;
        for (String key : List.of("layoutGroupId", "layoutClusterId")) {
            String value = seat.source().path(key).asText("");
            String candidate = table.item().source().path(key).asText("");
            if (value.isBlank() || candidate.isBlank()) continue;
            if (!value.equals(candidate)) return false;
            unique |= tables.stream().filter(other -> value.equals(other.item().source().path(key).asText(""))).count() == 1;
        }
        if (tables.size() == 1) return true;
        if (!unique) return false;
        for (var other : tables) {
            if (other == table) continue;
            double margin = Math.max(seat.widthMm(), seat.depthMm()) / 2;
            if (other.near(other.local(seat)) || distance(other.item(), seat) <= distance(table.item(), seat) + margin) return false;
        }
        if (table.side(local)) {
            for (var neighbor : seats) {
                var adjacent = table.local(neighbor);
                if (within(adjacent.across() - local.across()) && !table.side(adjacent)) return false;
            }
        }
        return true;
    }

    private static boolean straight(List<Local> row) {
        var range = row.stream().mapToDouble(Local::across).summaryStatistics();
        return row.size() >= 2 && within(range.getMax() - range.getMin());
    }

    private static ObjectNode rowFact(Table table, List<Local> row) {
        var primary = table.item();
        var items = row.stream().map(Local::seat).toList();
        double sign = Math.signum(row.getFirst().across());
        String side = direction(-table.sine() * sign, table.cosine() * sign);
        String sequence = items.stream().map(FurnitureControl::referenceId).collect(Collectors.joining("→"));
        var gaps = new StringJoiner("、");
        for (int index = 1; index < items.size(); index++) gaps.add(number(distance(items.get(index - 1), items.get(index))));
        String rotations = items.stream().map(item -> item.referenceId() + "=" + number(rotation(item)) + "°").collect(Collectors.joining("、"));
        var fact = fact("SIDE_ROW", primary.referenceId() + side + "：" + sequence + "，" + row.size()
            + "把座椅组成直线一排，与长边平行，相邻中心间距依次" + gaps + "mm，布局旋转" + rotations + "。")
            .put("primaryF", primary.referenceId()).put("primaryType", primary.type()).put("side", side).put("count", row.size());
        var refs = fact.putArray("furnitureRefs");
        items.forEach(item -> refs.add(item.referenceId()));
        var products = fact.putArray("productRefs");
        items.stream().map(FurnitureControl::productReferenceId).filter(value -> !value.isBlank()).distinct().forEach(products::add);
        return fact;
    }

    private static ObjectNode headFact(Table table, Local local) {
        var primary = table.item();
        var seat = local.seat();
        double sign = Math.signum(local.along());
        String direction = direction(table.cosine() * sign, table.sine() * sign);
        boolean centered = within(local.across());
        return fact("HEAD_SEAT", seat.referenceId() + "位于" + primary.referenceId() + direction + "端部，短边中心线偏差"
            + number(Math.abs(local.across())) + "mm，布局旋转" + number(rotation(seat)) + "°；"
            + (centered ? "保持端部居中关系。" : "保留向" + direction(-table.sine() * local.across(), table.cosine() * local.across()) + "的原有偏移。"))
            .put("primaryF", primary.referenceId()).put("primaryType", primary.type()).put("furnitureRef", seat.referenceId())
            .put("productRef", seat.productReferenceId()).put("direction", direction).put("centered", centered);
    }

    private static boolean seat(FurnitureControl item) {
        String role = item.source().path("layoutRole").asText("");
        return "seat".equals(role) || role.isBlank() && (item.type().contains("椅") || "chair".equals(item.source().at("/moduleSnapshot/kind").asText())
            || item.source().path("furnitureTemplateId").asText().startsWith("chair-"));
    }

    private static boolean table(FurnitureControl item) {
        String role = item.source().path("layoutRole").asText("");
        if (seat(item) || !role.isBlank() && !"primary".equals(role) || within(item.widthMm() - item.depthMm())) return false;
        String template = item.source().at("/moduleSnapshot/glyphTemplateId").asText(item.source().path("furnitureTemplateId").asText());
        String kind = item.source().at("/moduleSnapshot/kind").asText();
        if (item.worldGroundPolygon().size() != 4 || !kind.isBlank() && !kind.equals("desk") && !kind.equals("table")) return false;
        return item.type().contains("桌") || template.startsWith("desk-") || template.startsWith("table-") || !kind.isBlank();
    }

    static String fallback(String label) { return "严格保持" + label + "所示各家具的相对位置、排列连线和实际间距，不重新组织布局。"; }
    private static ObjectNode fact(String kind, String description) { return JsonNodeFactory.instance.objectNode().put("kind", kind).put("description", description); }
    private static double distance(FurnitureControl first, FurnitureControl second) { return Math.hypot(first.centerXmm() - second.centerXmm(), first.centerYmm() - second.centerYmm()); }
    private static double rotation(FurnitureControl item) { return item.source().path("rotation").asDouble(); }
    private static boolean within(double value) { return Math.abs(value) <= ALIGNMENT_MM + EPSILON_MM; }
    private static String number(double value) { return BigDecimal.valueOf(value).setScale(6, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString(); }
    private static String direction(double deltaX, double deltaY) {
        if (Math.abs(deltaX) > Math.abs(deltaY) * 1.5) return deltaX < 0 ? "左侧" : "右侧";
        if (Math.abs(deltaY) > Math.abs(deltaX) * 1.5) return deltaY < 0 ? "后侧" : "前侧";
        return (deltaY < 0 ? "后" : "前") + (deltaX < 0 ? "左" : "右") + "侧";
    }
}
