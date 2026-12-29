package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.service.OfficeMeetingFootprint.Point;
import java.awt.geom.Area;
import java.awt.geom.Path2D;
import java.awt.geom.PathIterator;
import java.awt.geom.Rectangle2D;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** Validate confirmed furniture independently of client-side button states. Drafts remain editable. */
public final class OfficeLayoutValidationPolicy {

    /**
     * 前端的 l-desk / rounded-l-desk 及其模板 ID，均按「主台面 + 侧翼」两块判定。
     * 必须与 frontend/app/utils/manualFurniture.ts 中 kind 为 l-desk / rounded-l-desk 的模板保持一致，
     * 否则前端可放、后端仍按整块矩形拒绝（例如漏掉 counter-l 时的 L 形前台）。
     */
    private static final Set<String> L_DESK_KINDS = Set.of(
        "l-desk", "rounded-l-desk", "desk-l", "desk-l-rounded", "desk-screen-l", "desk-manager-l", "desk-executive-l",
        "counter-l", "desk-manager-side");
    private static final Set<String> RECEPTION_SOFA_TEMPLATES = Set.of("sofa-single", "sofa-double", "sofa-triple", "sofa-module");
    private static final Set<String> FOUR_DESK_TEMPLATES = Set.of("desk-four-hidden", "desk-four-open");
    private static final Set<String> PAIR_DESK_TEMPLATES = Set.of("desk-pair", "desk-l-pair");
    /** 前端「单桌」变体的模板 ID 后缀。 */
    private static final String DESK_ONLY_SUFFIX = "-desk-only";

    private OfficeLayoutValidationPolicy() {}

    public static void requireConfirmedValid(JsonNode objects) {
        if (objects == null || !objects.isArray()) return;
        for (JsonNode zone : objects) {
            if (!"zone".equals(zone.path("kind").asText())) continue;
            List<JsonNode> furniture = new ArrayList<>();
            for (JsonNode item : objects) if ("furniture".equals(item.path("kind").asText()) && zone.path("id").asText().equals(item.path("zoneId").asText())) furniture.add(item);
            if (furniture.stream().noneMatch(item -> item.path("layoutConfirmed").asBoolean())) continue;
            Path2D.Double ring = new Path2D.Double();
            JsonNode points = zone.path("polygon");
            if (!"mm".equals(zone.path("reviewUnit").asText()) || !points.isArray() || points.size() < 3) throw new BusinessException("已确认排版缺少有效毫米空间");
            for (int i = 0; i < points.size(); i++) {
                JsonNode p = points.get(i);
                if (!p.isArray() || p.size() != 2 || !p.get(0).isNumber() || !p.get(1).isNumber() || !Double.isFinite(p.get(0).asDouble()) || !Double.isFinite(p.get(1).asDouble())) throw new BusinessException("空间坐标无效");
                if (i == 0) ring.moveTo(p.get(0).asDouble(), p.get(1).asDouble()); else ring.lineTo(p.get(0).asDouble(), p.get(1).asDouble());
            }
            ring.closePath();
            Area room = new Area(ring);
            // 泡泡图仅作布置可视化；已确认家具始终按真实房间轮廓核验。
            var blocksByFurniture = furniture.stream().map(item -> footprints(item, 0)).toList();
            var pathsByFurniture = blocksByFurniture.stream().map(blocks -> blocks.stream().map(OfficeLayoutValidationPolicy::blockPath).toList()).toList();
            var bounds = pathsByFurniture.stream().map(blocks -> blocks.stream().map(Path2D.Double::getBounds2D).toList()).toList();
            var collisionShapes = java.util.stream.IntStream.range(0, furniture.size())
                .mapToObj(i -> OfficeMeetingFootprint.parts(furniture.get(i), blocksByFurniture.get(i))).toList();
            var meetingGeometry = furniture.stream().map(OfficeMeetingFootprint::usesMeetingGeometry).toList();
            var oblique = furniture.stream().map(item -> hasObliqueRotation(number(item, "rotation"))).toList();
            var preciseGeometry = java.util.stream.IntStream.range(0, furniture.size())
                .mapToObj(i -> meetingGeometry.get(i) || oblique.get(i) || isYDesk(furniture.get(i))).toList();
            var tolerantGeometry = java.util.stream.IntStream.range(0, furniture.size())
                .mapToObj(i -> oblique.get(i) || isYDesk(furniture.get(i))).toList();
            List<Area> exclusions = new ArrayList<>();
            JsonNode preferences = zone.path("layoutPreferences");
            for (JsonNode area : preferences.path("exclusions")) exclusions.add(new Area(rectangle(area)));
            for (JsonNode obstacle : zone.path("obstacles")) {
                if (!zone.path("id").asText().equals(obstacle.path("spaceId").asText())) throw new BusinessException("建筑约束归属无效");
                // 窗与门洞开口线不是禁放面积；门扇净空仍按实际扇形避让。
                Area obstacleArea = obstacleArea(obstacle);
                String obstacleKind = obstacle.path("kind").asText();
                if (!"WINDOW".equals(obstacleKind) && !"DOOR_OPENING".equals(obstacleKind)) exclusions.add(obstacleArea);
            }
            // SE-R08：仅人工确认的消防净空构成禁放硬规则；历史提示型/无可信尺寸保持仅提示。
            List<Area> fireClearances = fireClearanceBounds(zone).stream().map(Area::new).toList();
            // 通道禁放带：语义对齐前端 channelRects（宽度+2×净距、包围盒裁剪、「仅从二排起」按 firstBlockDepthMm 豁免首排）。
            List<Rectangle2D.Double> channelBands = channelBands(points, preferences, furniture);
            JsonNode mixedSpacing = preferences.path("mixed").path("spacing");
            double mixedWall = nonNegative(mixedSpacing, "wallMm");
            double mixedGap = nonNegative(mixedSpacing, "gapMm");
            double mixedAisle = nonNegative(mixedSpacing, "aisleMm");
            for (int i = 0; i < furniture.size(); i++) {
                JsonNode item = furniture.get(i);
                if (!item.path("layoutConfirmed").asBoolean()) continue;
                if ("table-conference-racetrack".equals(OfficeMeetingFootprint.glyphId(item)) && item.path("w").asDouble() <= item.path("h").asDouble()) {
                    throw new BusinessException("跑道形环桌的宽度必须大于进深");
                }
                // L/Y 型桌保留内凹区域，斜向家具按旋转后的实际占地多边形核验。
                var paths = pathsByFurniture.get(i);
                double outsideTolerance = tolerantGeometry.get(i) ? 1 : 0;
                if (outsidePlacement(paths, room, outsideTolerance)) throw new BusinessException("已确认家具超出空间轮廓");
                // 座椅侧净空与椅子活动区仅作前端复核提示，不阻止确认保存。
                for (Area area : exclusions) if (blocksIntersectArea(paths, area, tolerantGeometry.get(i))) throw new BusinessException("已确认家具占用了入口或禁放区");
                // 消防净空禁放只限制非座椅类家具（大型不便移动家具），可移动座椅允许进入。
                if (isFireRestrictedFurniture(item)) {
                    for (Area area : fireClearances) if (blocksIntersectArea(paths, area, tolerantGeometry.get(i))) throw new BusinessException("已确认家具占用了消防净空禁放范围，请调整家具或净空");
                }
                for (Rectangle2D.Double band : channelBands) if (blocksIntersectArea(paths, new Area(band), tolerantGeometry.get(i))) throw new BusinessException("已确认家具压占通道，请调整家具或通道位置");
                for (int j = 0; j < furniture.size(); j++) {
                    boolean exact = preciseGeometry.get(i) || preciseGeometry.get(j);
                    if (i != j && blocksWithinGap(bounds.get(i), bounds.get(j), 0)
                        && (!exact || OfficeMeetingFootprint.intersects(collisionShapes.get(i), collisionShapes.get(j), 0))) {
                        throw new BusinessException(furnitureOverlapMessage(zone, item, furniture.get(j)));
                    }
                }
                String bundle = item.path("mixedBundleId").asText();
                if (mixedSpacing.isObject() && !bundle.isBlank()) {
                    var expanded = mixedWall == 0 ? paths : footprints(item, mixedWall).stream().map(OfficeLayoutValidationPolicy::blockPath).toList();
                    if (outsidePlacement(expanded, room, outsideTolerance)) throw new BusinessException("已确认组合家具离墙净距不足");
                    for (int j = 0; j < furniture.size(); j++) {
                        String other = furniture.get(j).path("mixedBundleId").asText();
                        double gap = other.isBlank() ? mixedGap : mixedAisle;
                        if (i != j && !bundle.equals(other) && blocksWithinGap(bounds.get(i), bounds.get(j), gap)
                            && (!(oblique.get(i) || oblique.get(j)) || OfficeMeetingFootprint.intersects(blocksByFurniture.get(i), blocksByFurniture.get(j), gap))) {
                            throw new BusinessException("已确认组合家具的净距不足");
                        }
                    }
                }
            }
            int target = preferences.path("targetSeats").asInt();
            if (preferences.has("targetSeats") && (!preferences.path("targetSeats").isIntegralNumber() || !preferences.path("targetSeats").canConvertToInt() || target < 0 || target > 500)) throw new BusinessException("目标人数无效");
            if (mixedSpacing.isObject() && furniture.stream().allMatch(item -> item.path("layoutConfirmed").asBoolean())) {
                String objective = preferences.path("objective").asText("target-seats");
                JsonNode quantity = preferences.path("fixedQuantity");
                if ("fixed-quantity".equals(objective)
                    && (!quantity.isIntegralNumber() || !quantity.canConvertToInt() || quantity.asInt() < 0 || quantity.asInt() > 500)) {
                    throw new BusinessException("组合目标套数无效");
                }
                boolean fixed = "fixed-quantity".equals(objective);
                long seats = furniture.stream().filter(item -> (!fixed || !item.path("mixedBundleId").asText().isBlank())
                    && !"seat".equals(item.path("layoutRole").asText())
                    && (item.path("furnitureTemplateId").asText().startsWith("desk-") || "职员桌".equals(item.path("moduleSnapshot").path("category").asText())))
                    .mapToLong(item -> fixed ? 1 : officeSeats(item)).sum();
                if (!"max-capacity".equals(objective) && seats < (fixed ? quantity.asInt() : target)) throw new BusinessException("当前组合的办公工位或套数不足");
            } else if (target > 0 && furniture.stream().allMatch(item -> item.path("layoutConfirmed").asBoolean())) {
                long seats = confirmedArrangementSeats(furniture);
                if (seats < target) throw new BusinessException("当前排版座位不足，请调整方案或目标人数");
            }
        }
    }

    private static long confirmedArrangementSeats(List<JsonNode> furniture) {
        var desks = furniture.stream().filter(item -> !"seat".equals(item.path("layoutRole").asText())
            && ("workstation".equals(item.path("layoutSettings").path("layoutContext").asText())
                || item.path("furnitureTemplateId").asText().startsWith("desk-")
                || "职员桌".equals(item.path("moduleSnapshot").path("category").asText()))).toList();
        if (!desks.isEmpty()) return desks.stream().mapToInt(OfficeLayoutValidationPolicy::officeSeats).sum();
        if (furniture.stream().anyMatch(item -> {
            String id = item.path("furnitureTemplateId").asText();
            return "meeting".equals(item.path("layoutSettings").path("layoutContext").asText())
                || id.startsWith("table-conference-") || id.startsWith("table-meeting-");
        })) return furniture.stream().mapToInt(OfficeLayoutValidationPolicy::meetingSeats).sum();
        if (furniture.stream().anyMatch(item -> RECEPTION_SOFA_TEMPLATES.contains(item.path("furnitureTemplateId").asText()))) {
            return furniture.stream().mapToLong(item -> switch (item.path("furnitureTemplateId").asText()) {
                case "sofa-single", "chair-lounge" -> 1;
                case "sofa-double" -> 2;
                case "sofa-triple" -> 3;
                case "sofa-module" -> Math.max(1, Math.round(item.path("w").asDouble() / 1440) * 2);
                default -> 0;
            }).sum();
        }
        JsonNode primary = furniture.stream().filter(item -> "primary".equals(item.path("layoutRole").asText())).findFirst().orElse(furniture.getFirst());
        return "other".equals(primary.path("layoutSettings").path("layoutContext").asText())
            ? furniture.stream().filter(item -> primary.path("furnitureTemplateId").asText().equals(item.path("furnitureTemplateId").asText())).count() : 0;
    }

    private static int meetingSeats(JsonNode item) {
        String id = item.path("furnitureTemplateId").asText();
        return switch (id) {
            case "sofa-meeting-double" -> 2;
            case "sofa-meeting-single" -> 1;
            case "chair-meeting-observer" -> 0;
            default -> id.startsWith("chair-") || "chair".equals(item.path("moduleSnapshot").path("kind").asText()) ? 1 : 0;
        };
    }

    private static int officeSeats(JsonNode item) {
        return isYDesk(item) ? 3 : isFourDesk(item) ? 4 : isPairDesk(item) ? 2 : 1;
    }

    private static boolean blocksWithinGap(List<Rectangle2D> first, List<Rectangle2D> second, double gap) {
        double epsilon = 0.001;
        for (Rectangle2D a : first) for (Rectangle2D b : second) {
            if (a.getMinX() < b.getMaxX() + gap - epsilon && b.getMinX() < a.getMaxX() + gap - epsilon
                && a.getMinY() < b.getMaxY() + gap - epsilon && b.getMinY() < a.getMaxY() + gap - epsilon) return true;
        }
        return false;
    }

    private static boolean outsidePlacement(List<Path2D.Double> blocks, Area placement, double tolerance) {
        for (Path2D.Double block : blocks) {
            Area outside = new Area(block);
            outside.subtract(placement);
            if (!outside.isEmpty() && (tolerance == 0 || polygonArea(outside) > tolerance)) return true;
        }
        return false;
    }

    private static boolean blocksIntersectArea(List<Path2D.Double> blocks, Area area, boolean oblique) {
        for (Path2D.Double block : blocks) {
            if (!area.getBounds2D().intersects(block.getBounds2D())) continue;
            Area intersection = new Area(block);
            intersection.intersect(area);
            if (!intersection.isEmpty() && (!oblique || polygonArea(intersection) > 0.001)) return true;
        }
        return false;
    }

    private static Path2D.Double blockPath(List<Point> points) {
        Path2D.Double path = new Path2D.Double();
        path.moveTo(points.getFirst().x(), points.getFirst().y());
        for (Point point : points.subList(1, points.size())) path.lineTo(point.x(), point.y());
        path.closePath();
        return path;
    }

    /** Boolean operations on polygon edges can leave a sub-millimetre sliver at contact. */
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
                default -> { } // The closing segment returns to the translated origin.
            }
        }
        return Math.abs(sum) / 2;
    }

    static String furnitureOverlapMessage(JsonNode zone, JsonNode first, JsonNode second) {
        String space = zone.path("name").asText("").trim();
        String prefix = space.isBlank() ? "空间内" : "空间「" + space + "」内";
        return prefix + furnitureLocation(first) + "与" + furnitureLocation(second) + "的占地重叠";
    }

    private static String furnitureLocation(JsonNode item) {
        String name = item.path("label").asText("").trim();
        if (name.isBlank()) name = item.path("moduleSnapshot").path("name").asText("").trim();
        if (name.isBlank()) name = "家具 " + item.path("id").asText();
        return "「" + name + "」（" + Math.round(item.path("x").asDouble()) + ", "
            + Math.round(item.path("y").asDouble()) + " mm）";
    }

    private static double number(JsonNode node, String key) {
        if (!node.path(key).isNumber() || !Double.isFinite(node.path(key).asDouble())) throw new BusinessException("家具或预留区域尺寸无效");
        return node.path(key).asDouble();
    }
    private static double nonNegative(JsonNode node, String key) {
        if (!node.has(key)) return 0;
        double value = number(node, key);
        if (value < 0) throw new BusinessException("预留间距不能为负数");
        return value;
    }
    private static Rectangle2D.Double rectangle(JsonNode node) {
        double x = number(node, "x"), y = number(node, "y"), w = number(node, "w"), h = number(node, "h");
        if (w <= 0 || h <= 0) throw new BusinessException("家具或预留区域尺寸无效");
        return new Rectangle2D.Double(x, y, w, h);
    }
    /** Mirrors frontend channelRects: keep-out band = widthMm + 2×clearanceMm, clipped to the polygon bounding box; startMm/endMm bound the travel-axis span (default full); fromSecondRow vertical channels start below the saved first-block depth. */
    private static List<Rectangle2D.Double> channelBands(JsonNode points, JsonNode preferences, List<JsonNode> furniture) {
        JsonNode channels = preferences.path("channels");
        if (!channels.isArray() || channels.isEmpty()) return List.of();
        double minX = Double.MAX_VALUE, minY = Double.MAX_VALUE, maxX = -Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
        for (JsonNode p : points) {
            minX = Math.min(minX, p.get(0).asDouble()); maxX = Math.max(maxX, p.get(0).asDouble());
            minY = Math.min(minY, p.get(1).asDouble()); maxY = Math.max(maxY, p.get(1).asDouble());
        }
        Double firstBlockDepth = null;
        for (JsonNode item : furniture) {
            JsonNode value = item.path("layoutSettings").path("firstBlockDepthMm");
            if (value.isNumber() && Double.isFinite(value.asDouble())) { firstBlockDepth = value.asDouble(); break; }
        }
        List<Rectangle2D.Double> bands = new ArrayList<>();
        for (JsonNode channel : channels) {
            JsonNode offsetNode = channel.path("offsetMm"), widthNode = channel.path("widthMm");
            if (!offsetNode.isNumber() || !widthNode.isNumber()) continue;
            double offset = offsetNode.asDouble(), width = widthNode.asDouble();
            if (!Double.isFinite(offset) || !Double.isFinite(width) || width < 1) continue;
            JsonNode clearanceNode = channel.path("clearanceMm");
            double clearance = clearanceNode.isNumber() && Double.isFinite(clearanceNode.asDouble()) && clearanceNode.asDouble() > 0 ? clearanceNode.asDouble() : 0;
            JsonNode startNode = channel.path("startMm"), endNode = channel.path("endMm");
            Double start = startNode.isNumber() && Double.isFinite(startNode.asDouble()) ? startNode.asDouble() : null;
            Double end = endNode.isNumber() && Double.isFinite(endNode.asDouble()) ? endNode.asDouble() : null;
            if ("vertical".equals(channel.path("orientation").asText())) {
                double axisFrom = start != null ? Math.max(minY, start) : minY, axisTo = end != null ? Math.min(maxY, end) : maxY;
                if (channel.path("fromSecondRow").asBoolean() && firstBlockDepth != null && firstBlockDepth > 0 && firstBlockDepth < maxY - minY) axisFrom = Math.max(axisFrom, minY + firstBlockDepth);
                double from = Math.max(minX, offset - clearance), to = Math.min(maxX, offset + width + clearance);
                if (to > from && axisTo > axisFrom) bands.add(new Rectangle2D.Double(from, axisFrom, to - from, axisTo - axisFrom));
            } else {
                double axisFrom = start != null ? Math.max(minX, start) : minX, axisTo = end != null ? Math.min(maxX, end) : maxX;
                double from = Math.max(minY, offset - clearance), to = Math.min(maxY, offset + width + clearance);
                if (to > from && axisTo > axisFrom) bands.add(new Rectangle2D.Double(axisFrom, from, axisTo - axisFrom, to - from));
            }
        }
        return bands;
    }
    private static Area obstacleArea(JsonNode obstacle) {
        JsonNode outer = obstacle.path("geometry").path("outer");
        if (!"WORLD_MM".equals(obstacle.path("geometry").path("coordinateSystem").asText()) || !outer.isArray() || outer.size() < 3) throw new BusinessException("建筑约束需要有效毫米轮廓");
        Path2D.Double path = new Path2D.Double();
        for (int index = 0; index < outer.size(); index++) {
            JsonNode point = outer.get(index);
            if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber()) throw new BusinessException("建筑约束坐标无效");
            double x = point.get(0).asDouble(), y = -point.get(1).asDouble();
            if (!Double.isFinite(x) || !Double.isFinite(y)) throw new BusinessException("建筑约束坐标无效");
            if (index == 0) path.moveTo(x, y); else path.lineTo(x, y);
        }
        path.closePath();
        if (path.getBounds2D().getWidth() <= 0 || path.getBounds2D().getHeight() <= 0) throw new BusinessException("建筑约束尺寸无效");
        return new Area(path);
    }

    /**
     * 与前端 fireClearance.ts/facilityClearanceRing 同口径：人工确认且有正数净空的消防设备，
     * 按占地包围盒外扩 clearanceMm 生成禁放区（设施坐标 WORLD_MM Y 向上，转为画布 Y 向下）。
     */
    static List<Rectangle2D.Double> fireClearanceBounds(JsonNode zone) {
        List<Rectangle2D.Double> bounds = new ArrayList<>();
        JsonNode facilities = zone.path("facilities");
        if (!facilities.isArray()) return bounds;
        for (JsonNode facility : facilities) {
            if (!"FIRE_FACILITY".equals(facility.path("kind").asText())) continue;
            if (!"polygon".equals(facility.path("shape").asText())) continue;
            if (!facility.path("clearanceConfirmed").asBoolean(false)) continue;
            JsonNode clearanceNode = facility.path("clearanceMm");
            if (!clearanceNode.isNumber() || !Double.isFinite(clearanceNode.asDouble()) || clearanceNode.asDouble() <= 0) continue;
            double clearance = clearanceNode.asDouble();
            JsonNode points = facility.path("pointsMm");
            if (!points.isArray() || points.size() < 3) continue;
            double minX = Double.MAX_VALUE, minY = Double.MAX_VALUE, maxX = -Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
            for (JsonNode point : points) {
                if (!point.isArray() || point.size() != 2 || !point.get(0).isNumber() || !point.get(1).isNumber()) throw new BusinessException("消防净空标注坐标无效");
                double x = point.get(0).asDouble(), y = -point.get(1).asDouble();
                if (!Double.isFinite(x) || !Double.isFinite(y)) throw new BusinessException("消防净空标注坐标无效");
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
            if (maxX - minX <= 0 || maxY - minY <= 0) throw new BusinessException("消防净空标注尺寸无效");
            bounds.add(new Rectangle2D.Double(minX - clearance, minY - clearance,
                maxX - minX + 2 * clearance, maxY - minY + 2 * clearance));
        }
        return bounds;
    }

    /** 与前端 isFireClearanceRestrictedFurniture 一致：仅座椅类家具（可移动）允许进入消防净空。 */
    private static boolean isFireRestrictedFurniture(JsonNode item) {
        if ("seat".equals(item.path("layoutRole").asText())) return false;
        JsonNode snapshot = item.path("moduleSnapshot");
        String templateId = item.path("furnitureTemplateId").asText("");
        if (templateId.isBlank()) templateId = snapshot.path("glyphTemplateId").asText("");
        if (templateId.startsWith("chair-")) return false;
        String kind = snapshot.path("kind").asText("");
        if ("chair".equals(kind) || "seat".equals(kind)) return false;
        return !"座椅".equals(snapshot.path("category").asText());
    }
    /** 与前端一致：L 型桌拆成主台面和侧翼，Y 型桌使用三臂凹弧轮廓，占地绕家具中心旋转。 */
    private static List<List<Point>> footprints(JsonNode item, double margin) {
        Rectangle2D.Double rect = rectangle(item);
        double angle = number(item, "rotation");
        if (isYDesk(item)) return yDeskFootprints(item, rect, angle);
        if (LPairDeskGeometry.matches(item)) {
            boolean mirrorX = item.path("mirrorX").asBoolean(false);
            boolean mirrorY = item.path("mirrorY").asBoolean(false);
            return LPairDeskGeometry.blocks(item, rect.width, rect.height).stream().map(block -> {
                double x = mirrorX ? rect.width - block.x - block.width : block.x;
                double y = mirrorY ? rect.height - block.y - block.height : block.y;
                return rotatedBlock(rect, angle, x, y, block.width, block.height, margin);
            }).toList();
        }
        boolean lDesk = L_DESK_KINDS.contains(furnitureKind(item));
        double wing = Math.min(item.path("wingWidthMm").isNumber() ? item.path("wingWidthMm").asDouble() : 550,
            Math.min(rect.width / 2, rect.height / 2));
        String templateId = item.path("furnitureTemplateId").asText("");
        double desktopDepth = Math.min(rect.height * 0.48, templateId.startsWith("desk-executive") ? 800 : 650);
        if (!lDesk || wing <= 0 || desktopDepth <= 0 || desktopDepth >= rect.height) {
            return List.of(rotatedBlock(rect, angle, 0, 0, rect.width, rect.height, margin));
        }
        boolean mirrorX = item.path("mirrorX").asBoolean(false);
        boolean mirrorY = item.path("mirrorY").asBoolean(false);
        double wingX = mirrorX ? 0 : rect.width - wing;
        double desktopY = mirrorY ? rect.height - desktopDepth : 0;
        double wingY = mirrorY ? 0 : desktopDepth;
        return List.of(
            rotatedBlock(rect, angle, 0, desktopY, rect.width, desktopDepth, margin),
            rotatedBlock(rect, angle, wingX, wingY, wing, rect.height - desktopDepth, margin));
    }

    private static String furnitureKind(JsonNode item) {
        String snapshotKind = item.path("moduleSnapshot").path("kind").asText("");
        if (!snapshotKind.isBlank()) return snapshotKind;
        // 前端目录会把带座椅的模板再生成一个「单桌」变体（id 追加 -desk-only，kind 沿用原模板），
        // 这里先还原基础模板 ID，否则 desk-l-desk-only 之类会被当成普通整块矩形。
        String templateId = item.path("furnitureTemplateId").asText("");
        String baseId = templateId.endsWith(DESK_ONLY_SUFFIX)
            ? templateId.substring(0, templateId.length() - DESK_ONLY_SUFFIX.length()) : templateId;
        return L_DESK_KINDS.contains(baseId) ? "l-desk" : "desk-y".equals(baseId) ? "y-desk"
            : FOUR_DESK_TEMPLATES.contains(baseId) ? "four-desk" : PAIR_DESK_TEMPLATES.contains(baseId) ? "pair-desk" : "";
    }

    private static boolean isYDesk(JsonNode item) {
        return "y-desk".equals(furnitureKind(item));
    }

    private static boolean isFourDesk(JsonNode item) {
        return "four-desk".equals(furnitureKind(item));
    }

    private static boolean isPairDesk(JsonNode item) {
        return "pair-desk".equals(furnitureKind(item));
    }

    private static List<List<Point>> yDeskFootprints(JsonNode item, Rectangle2D.Double rect, double angle) {
        List<Point> outline = yDeskOutline(rect.width, rect.height);
        double radians = Math.toRadians(angle);
        boolean oblique = hasObliqueRotation(angle);
        double cos = oblique ? Math.cos(radians) : Math.round(Math.cos(radians));
        double sin = oblique ? Math.sin(radians) : Math.round(Math.sin(radians));
        int mirrorX = item.path("mirrorX").asBoolean() ? -1 : 1;
        int mirrorY = item.path("mirrorY").asBoolean() ? -1 : 1;
        List<Point> transformed = outline.stream().map(point -> {
            double dx = (point.x() - rect.width / 2) * mirrorX;
            double dy = (point.y() - rect.height / 2) * mirrorY;
            return new Point(rect.x + rect.width / 2 + dx * cos - dy * sin,
                rect.y + rect.height / 2 + dx * sin + dy * cos);
        }).toList();
        return triangulateYDesk(transformed);
    }

    /** Same three 120-degree arms and eight-step quadratic seat arcs as yDeskGeometry.ts. */
    private static List<Point> yDeskOutline(double width, double height) {
        final double baseLength = 1000, baseWidth = 1200;
        double[] angles = {-90, 30, 150};
        List<Point> first = new ArrayList<>(), second = new ArrayList<>();
        for (double angle : angles) {
            double radians = Math.toRadians(angle);
            double rx = Math.cos(radians), ry = Math.sin(radians);
            double endX = rx * baseLength, endY = ry * baseLength;
            double px = -ry, py = rx;
            first.add(new Point(endX - px * baseWidth / 2, endY - py * baseWidth / 2));
            second.add(new Point(endX + px * baseWidth / 2, endY + py * baseWidth / 2));
        }
        double minX = Double.MAX_VALUE, minY = Double.MAX_VALUE, maxX = -Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
        for (Point point : concat(first, second)) {
            minX = Math.min(minX, point.x()); maxX = Math.max(maxX, point.x());
            minY = Math.min(minY, point.y()); maxY = Math.max(maxY, point.y());
        }
        double scaleX = width / (maxX - minX), scaleY = height / (maxY - minY);
        double notchRadius = baseWidth / Math.sqrt(3);
        double tangentLength = baseWidth / 3;
        List<Point> outline = new ArrayList<>();
        for (int index = 0; index < 3; index++) {
            int next = (index + 1) % 3;
            Point armFirst = first.get(index), armSecond = second.get(index);
            outline.add(scaleYPoint(armFirst, minX, minY, scaleX, scaleY));
            outline.add(scaleYPoint(armSecond, minX, minY, scaleX, scaleY));
            double angle = Math.toRadians(angles[index] + 60);
            double controlX = Math.cos(angle) * notchRadius, controlY = Math.sin(angle) * notchRadius;
            double currentAngle = Math.toRadians(angles[index]), nextAngle = Math.toRadians(angles[next]);
            double startX = controlX + Math.cos(currentAngle) * tangentLength;
            double startY = controlY + Math.sin(currentAngle) * tangentLength;
            double endX = controlX + Math.cos(nextAngle) * tangentLength;
            double endY = controlY + Math.sin(nextAngle) * tangentLength;
            // 外臂保留直边；仅在相邻臂之间用二次曲线形成内凹座位边。
            outline.add(scaleYPoint(new Point(startX, startY), minX, minY, scaleX, scaleY));
            for (int step = 1; step <= 8; step++) {
                double t = step / 8.0, u = 1 - t;
                outline.add(scaleYPoint(new Point(
                    u * u * startX + 2 * u * t * controlX + t * t * endX,
                    u * u * startY + 2 * u * t * controlY + t * t * endY),
                    minX, minY, scaleX, scaleY));
            }
        }
        return outline;
    }

    private static List<Point> concat(List<Point> first, List<Point> second) {
        List<Point> result = new ArrayList<>(first);
        result.addAll(second);
        return result;
    }

    private static Point scaleYPoint(Point point, double minX, double minY, double scaleX, double scaleY) {
        return new Point((point.x() - minX) * scaleX, (point.y() - minY) * scaleY);
    }

    private static double cross(Point a, Point b, Point c) {
        return (b.x() - a.x()) * (c.y() - a.y()) - (b.y() - a.y()) * (c.x() - a.x());
    }

    private static boolean insideTriangle(Point point, Point a, Point b, Point c) {
        return cross(a, b, point) >= -1e-7 && cross(b, c, point) >= -1e-7 && cross(c, a, point) >= -1e-7;
    }

    private static List<List<Point>> triangulateYDesk(List<Point> outline) {
        List<Point> remaining = new ArrayList<>(outline);
        double twiceArea = 0;
        for (int i = 0; i < remaining.size(); i++) {
            Point point = remaining.get(i), next = remaining.get((i + 1) % remaining.size());
            twiceArea += point.x() * next.y() - next.x() * point.y();
        }
        if (twiceArea < 0) java.util.Collections.reverse(remaining);
        List<List<Point>> triangles = new ArrayList<>();
        int guard = outline.size() * outline.size();
        while (remaining.size() > 3 && guard-- > 0) {
            boolean clipped = false;
            for (int index = 0; index < remaining.size(); index++) {
                int previousIndex = (index + remaining.size() - 1) % remaining.size();
                int nextIndex = (index + 1) % remaining.size();
                Point previous = remaining.get(previousIndex), current = remaining.get(index), next = remaining.get(nextIndex);
                if (cross(previous, current, next) <= 1e-7) continue;
                boolean contains = false;
                for (int candidate = 0; candidate < remaining.size(); candidate++) {
                    if (candidate == previousIndex || candidate == index || candidate == nextIndex) continue;
                    if (insideTriangle(remaining.get(candidate), previous, current, next)) { contains = true; break; }
                }
                if (contains) continue;
                triangles.add(List.of(previous, current, next));
                remaining.remove(index);
                clipped = true;
                break;
            }
            if (!clipped) break;
        }
        if (remaining.size() == 3 && Math.abs(cross(remaining.get(0), remaining.get(1), remaining.get(2))) > 1e-7) {
            triangles.add(List.copyOf(remaining));
        }
        if (triangles.isEmpty()) throw new BusinessException("Y 型桌占地轮廓无效");
        return triangles;
    }

    private static boolean hasObliqueRotation(double angle) {
        return Math.abs(angle - Math.round(angle / 90) * 90.0) > 1e-8;
    }

    private static List<Point> rotatedBlock(Rectangle2D.Double origin, double angle,
                                            double x, double y, double w, double h, double margin) {
        double radians = Math.toRadians(angle);
        boolean oblique = hasObliqueRotation(angle);
        double cos = oblique ? Math.cos(radians) : Math.round(Math.cos(radians));
        double sin = oblique ? Math.sin(radians) : Math.round(Math.sin(radians));
        double cx = origin.width / 2, cy = origin.height / 2;
        var corners = List.of(new Point(x - margin, y - margin), new Point(x + w + margin, y - margin),
            new Point(x + w + margin, y + h + margin), new Point(x - margin, y + h + margin));
        return corners.stream().map(point -> new Point(
            origin.x + cx + (point.x() - cx) * cos - (point.y() - cy) * sin,
            origin.y + cy + (point.x() - cx) * sin + (point.y() - cy) * cos)).toList();
    }
}
