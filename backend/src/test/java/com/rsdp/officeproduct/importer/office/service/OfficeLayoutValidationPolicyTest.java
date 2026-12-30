package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class OfficeLayoutValidationPolicyTest {
    private final ObjectMapper json = new ObjectMapper();
    private ArrayNode scene() throws Exception {
        return (ArrayNode) json.readTree("""
            [{"id":"R","kind":"zone","zoneType":"MEETING_ROOM","reviewUnit":"mm","polygon":[[0,0],[8000,0],[8000,6000],[0,6000]],"layoutPreferences":{"targetSeats":0,"exclusions":[]}},
             {"id":"T","kind":"furniture","zoneId":"R","layoutConfirmed":true,"x":2000,"y":2000,"w":2800,"h":1200,"rotation":0,"layoutGroupId":"auto:R","layoutRole":"primary","furnitureTemplateId":"table-conference-rect"}]
            """);
    }

    @Test void capacityUsesRealReceptionSeatsAndIgnoresFirstAccessoryInOfficeLayout() throws Exception {
        ArrayNode reception = scene();
        ((ObjectNode) reception.get(0).path("layoutPreferences")).put("targetSeats", 4);
        ObjectNode sofa = (ObjectNode) reception.get(1);
        sofa.put("furnitureTemplateId", "sofa-double").put("w", 1600).put("h", 800);
        sofa.putObject("layoutSettings").put("layoutContext", "other");
        reception.add(sofa.deepCopy().put("id", "S2").put("x", 4000));
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(reception));

        ArrayNode office = scene();
        ((ObjectNode) office.get(0).path("layoutPreferences")).put("targetSeats", 2);
        ObjectNode cabinet = (ObjectNode) office.get(1);
        cabinet.put("furnitureTemplateId", "cabinet-high").put("w", 900).put("h", 400);
        cabinet.putObject("layoutSettings").put("layoutContext", "other");
        ObjectNode desk = cabinet.deepCopy().put("id", "D1").put("x", 3500).put("w", 1200).put("h", 650)
            .put("furnitureTemplateId", "desk-straight-desk-only");
        desk.putObject("layoutSettings").put("layoutContext", "workstation");
        office.add(desk).add(desk.deepCopy().put("id", "D2").put("x", 5100));
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(office));
        office.remove(3);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(office));
    }
    @Test void obliqueFurnitureRejectsRealOverlapButAllowsIntersectingBounds() throws Exception {
        ArrayNode objects = scene();
        ObjectNode first = (ObjectNode) objects.get(1);
        first.put("furnitureTemplateId", "desk-straight").put("w", 1000).put("h", 100).put("rotation", 45);
        double offset = 500 / Math.sqrt(2);
        ObjectNode neighbor = first.deepCopy().put("id", "N").put("x", 2000 - offset).put("y", 2000 + offset);
        objects.add(neighbor);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        double overlappingOffset = 50 / Math.sqrt(2);
        neighbor.put("x", 2000 - overlappingOffset).put("y", 2000 + overlappingOffset);
        assertTrue(assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects))
            .getMessage().contains("占地重叠"));
    }

    @Test void roundFurnitureAllowsSharedBoundsAtEmptyCorners() throws Exception {
        for (String template : List.of("table-conference-round", "table-dining-round", "coffee-round")) {
            ArrayNode objects = scene();
            ObjectNode table = (ObjectNode) objects.get(1);
            table.put("furnitureTemplateId", template).put("x", 2000).put("y", 2000).put("w", 1000).put("h", 1000);
            ObjectNode chair = table.deepCopy().put("id", "N").put("furnitureTemplateId", "chair-office")
                .put("x", 2900).put("y", 2900).put("w", 200).put("h", 200);
            objects.add(chair);
            assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), template);
            chair.put("x", 2675).put("y", 2675);
            assertTrue(assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects))
                .getMessage().contains("占地重叠"), template);
        }
    }

    @Test void obliqueFurnitureChecksActualRoomBoundaryAndExclusion() throws Exception {
        ArrayNode objects = scene();
        ObjectNode zone = (ObjectNode) objects.get(0);
        ObjectNode desk = (ObjectNode) objects.get(1);
        desk.put("furnitureTemplateId", "desk-straight").put("w", 1000).put("h", 100).put("rotation", 45);
        var ring = zone.putArray("polygon");
        double scale = 1 / Math.sqrt(2);
        for (int[] point : new int[][] {{-520, -70}, {520, -70}, {520, 70}, {-520, 70}}) {
            ring.addArray().add(2500 + (point[0] - point[1]) * scale).add(2050 + (point[0] + point[1]) * scale);
        }
        var exclusion = ((ArrayNode) zone.path("layoutPreferences").path("exclusions")).addObject()
            .put("x", 2120).put("y", 2375).put("w", 80).put("h", 40);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        exclusion.put("x", 2480).put("y", 2030);
        assertTrue(assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects))
            .getMessage().contains("入口或禁放区"));
        ((ArrayNode) zone.path("layoutPreferences").path("exclusions")).removeAll();
        desk.put("y", 2050);
        assertTrue(assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects))
            .getMessage().contains("超出空间轮廓"));
    }

    @Test void lDeskInnerCornerAllowsChairWhileWingStillBlocks() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "L").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 1000).put("y", 1000).put("w", 1400).put("h", 1400).put("rotation", 0)
            .put("wingWidthMm", 550).put("furnitureTemplateId", "desk-l").put("layoutRole", "primary")
            .put("layoutGroupId", "auto:R");
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1150).put("y", 1750).put("w", 550).put("h", 580)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        // 主台面深 650、侧翼从 x=1850 起：内角放椅不算重叠
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        // 压到侧翼上仍判重叠
        chair.put("x", 1900);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void yDeskUsesConcaveOutlineForCollisionAtAnyAngle() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        ObjectNode desk = objects.addObject().put("id", "Y").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 2312).put("h", 2010)
            .put("rotation", 0).put("furnitureTemplateId", "desk-y-desk-only").put("layoutRole", "primary");
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 80).put("h", 80)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "外包矩形角部不是 Y 桌实体");
        placeChairAtYLocal(chair, desk, 1680, 120);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects),
            "Y 桌外臂从外端开始保持直边，直边范围内必须是实体");
        chair.put("x", 2050).put("y", 1900);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "中心实体必须判重叠");

        desk.put("rotation", 37);
        placeChairAtYLocal(chair, desk, 40, 40);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "任意角旋转后仍保留角部空白");
        placeChairAtYLocal(chair, desk, 1110, 960);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    private void placeChairAtYLocal(ObjectNode chair, ObjectNode desk, double localX, double localY) {
        double w = desk.path("w").asDouble(), h = desk.path("h").asDouble();
        double radians = Math.toRadians(desk.path("rotation").asDouble());
        double dx = localX - w / 2, dy = localY - h / 2;
        double centerX = desk.path("x").asDouble() + w / 2 + dx * Math.cos(radians) - dy * Math.sin(radians);
        double centerY = desk.path("y").asDouble() + h / 2 + dx * Math.sin(radians) + dy * Math.cos(radians);
        chair.put("x", centerX - chair.path("w").asDouble() / 2).put("y", centerY - chair.path("h").asDouble() / 2);
    }

    @Test void yDeskCountsThreePeopleButOneFixedFurnitureModule() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        ObjectNode desk = objects.addObject().put("id", "Y").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 2312).put("h", 2010)
            .put("rotation", 0).put("furnitureTemplateId", "desk-y-desk-only").put("layoutRole", "primary");
        ObjectNode preferences = (ObjectNode) objects.get(0).path("layoutPreferences");
        preferences.put("targetSeats", 3);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        preferences.put("targetSeats", 4);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));

        preferences.put("targetSeats", 0).put("objective", "fixed-quantity").put("fixedQuantity", 1);
        preferences.putObject("mixed").putObject("spacing").put("wallMm", 0).put("gapMm", 0).put("aisleMm", 0);
        desk.put("mixedBundleId", "office");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "固定套数仍是一件 Y 桌模块");
        preferences.put("fixedQuantity", 2);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void fourDeskCountsFourPeopleButOneFixedFurnitureModule() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "F").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 2800).put("h", 1200)
            .put("rotation", 0).put("furnitureTemplateId", "desk-four-open-desk-only").put("layoutRole", "primary");
        ObjectNode preferences = (ObjectNode) objects.get(0).path("layoutPreferences");
        preferences.put("targetSeats", 4);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        preferences.put("targetSeats", 5);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));

        preferences.put("targetSeats", 0).put("objective", "fixed-quantity").put("fixedQuantity", 1);
        preferences.putObject("mixed").putObject("spacing").put("wallMm", 0).put("gapMm", 0).put("aisleMm", 0);
        ((ObjectNode) objects.get(1)).put("mixedBundleId", "office");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "固定套数仍是一件四人桌模块");
        preferences.put("fixedQuantity", 2);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void pairDeskCountsTwoPeople() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "P").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 1200).put("h", 1200)
            .put("rotation", 0).put("furnitureTemplateId", "desk-pair-desk-only").put("layoutRole", "primary");
        ObjectNode preferences = (ObjectNode) objects.get(0).path("layoutPreferences");
        preferences.put("targetSeats", 2);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        preferences.put("targetSeats", 3);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void lPairDeskCountsTwoSeatsAndKeepsConcaveCutouts() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "LP").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 1400).put("h", 2800)
            .put("rotation", 0).put("wingWidthMm", 550).put("furnitureTemplateId", "desk-l-pair-desk-only")
            .put("layoutRole", "primary");
        ObjectNode preferences = (ObjectNode) objects.get(0).path("layoutPreferences");
        preferences.put("targetSeats", 2);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        preferences.put("targetSeats", 3);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));

        preferences.put("targetSeats", 0);
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1800).put("y", 1100).put("w", 200).put("h", 200)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        // 左通长台面 + 右侧中段台面：右上缺口可放椅
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        chair.put("y", 1800);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void horizontalLPairDeskCountsTwoSeatsAndKeepsSideCutouts() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "LP").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 2800).put("h", 1400)
            .put("rotation", 0).put("wingWidthMm", 550).put("furnitureTemplateId", "desk-l-pair-desk-only")
            .put("layoutRole", "primary");
        ObjectNode preferences = (ObjectNode) objects.get(0).path("layoutPreferences");
        preferences.put("targetSeats", 2);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        preferences.put("targetSeats", 3);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));

        preferences.put("targetSeats", 0);
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1100).put("y", 1900).put("w", 200).put("h", 200)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        // 顶部通长台面 + 中央翼板：左下缺口可放椅
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        chair.put("x", 2200);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void resizedVerticalLPairMatchesGuideAndAllowsOnlyTouchingCabinet() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        ObjectNode desk = objects.addObject().put("id", "LP").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1000).put("y", 1000).put("w", 1400).put("h", 1600)
            .put("rotation", 0).put("wingWidthMm", 550).put("furnitureTemplateId", "desk-l-pair-desk-only");
        ObjectNode cabinet = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1400).put("y", 1100).put("w", 250).put("h", 200)
            .put("rotation", 0).put("furnitureTemplateId", "cabinet-low");
        var guide = RenderPreviewScene.furnitureShape(desk);
        assertTrue(guide.contains(1399, 1100));
        assertFalse(guide.contains(1401, 1100));
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        cabinet.put("x", 1399);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void mirroredLDeskConfirmationUsesTheSameInnerCornerAsTheFrontend() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "L").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 1000).put("y", 1000).put("w", 1400).put("h", 1400).put("rotation", 0)
            .put("mirrorY", true).put("wingWidthMm", 550).put("furnitureTemplateId", "desk-l")
            .put("layoutRole", "primary").put("layoutGroupId", "auto:R");
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1150).put("y", 1100).put("w", 550).put("h", 580)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects),
            "垂直镜像后，台面上方的内角应容纳椅子");
        chair.put("y", 1900);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects),
            "未镜像时的内角在垂直镜像后是主台面，不能再按旧几何接受");
    }

    @Test void doubleMirroredLDeskMatchesHalfTurnConfirmationGeometry() throws Exception {
        ArrayNode mirrored = scene();
        mirrored.remove(1);
        mirrored.addObject().put("id", "L").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 1000).put("y", 1000).put("w", 1400).put("h", 1400).put("rotation", 0)
            .put("mirrorX", true).put("mirrorY", true).put("wingWidthMm", 550).put("furnitureTemplateId", "desk-l")
            .put("layoutRole", "primary").put("layoutGroupId", "auto:R");
        mirrored.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 1850).put("y", 1100).put("w", 550).put("h", 580).put("rotation", 0)
            .put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(mirrored));
        ((ObjectNode) mirrored.get(1)).put("mirrorX", false).put("mirrorY", false).put("rotation", 180);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(mirrored),
            "双轴镜像与旋转 180 度应有相同确认占地");
    }

    @Test void mirroredVideoTableChecksTheReflectedContourBeforeRotation() throws Exception {
        ArrayNode objects = scene();
        ObjectNode table = (ObjectNode) objects.get(1);
        table.put("furnitureTemplateId", "table-meeting-video-v").put("x", 1000).put("y", 1000)
            .put("w", 4000).put("h", 2000);
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 2750).put("y", 1060).put("w", 500).put("h", 500)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");

        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        table.put("mirrorY", true);
        assertTrue(assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects))
            .getMessage().contains("占地重叠"));
        chair.put("y", 2440);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));

        table.put("rotation", 90);
        chair.put("x", 3440).put("y", 1750);
        assertTrue(assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects))
            .getMessage().contains("占地重叠"));
        chair.put("x", 2060);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void overlapNamesTheConfirmedAndDraftFurnitureWhileZeroGapIsAllowed() throws Exception {
        ArrayNode objects = scene();
        ((ObjectNode) objects.get(0)).put("name", "测试会议室");
        ((ObjectNode) objects.get(1)).put("label", "主会议桌");
        ObjectNode cabinet = objects.addObject().put("id", "K").put("kind", "furniture").put("zoneId", "R")
            .put("label", "收纳柜").put("x", 4800).put("y", 2000).put("w", 600).put("h", 600).put("rotation", 0);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        cabinet.put("x", 4650);
        var error = assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        assertEquals("空间「测试会议室」内「主会议桌」（2000, 2000 mm）与「收纳柜」（4650, 2000 mm）的占地重叠", error.getMessage());
    }

    @Test void lCounterInnerCornerAllowsChairWhileWingStillBlocks() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        objects.addObject().put("id", "K").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 1000).put("y", 1000).put("w", 2200).put("h", 1500).put("rotation", 0)
            .put("wingWidthMm", 550).put("furnitureTemplateId", "counter-l").put("layoutRole", "primary")
            .put("layoutGroupId", "auto:R");
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1200).put("y", 1750).put("w", 550).put("h", 580)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        // L 形前台：主台面深 650、侧翼从 x=2650 起，内角放椅不算重叠
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        // 压到侧翼上仍判重叠
        chair.put("x", 2700);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void deskOnlyVariantOfLCornerDeskKeepsInnerCornerOpen() throws Exception {
        ArrayNode objects = scene();
        objects.remove(1);
        // 前端目录的「单桌」变体：desk-executive-l 派生为 desk-executive-l-desk-only
        objects.addObject().put("id", "E").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 1000).put("y", 1000).put("w", 2000).put("h", 1600).put("rotation", 0)
            .put("wingWidthMm", 550).put("furnitureTemplateId", "desk-executive-l-desk-only")
            .put("layoutRole", "primary").put("layoutGroupId", "auto:R");
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R")
            .put("layoutConfirmed", true).put("x", 1100).put("y", 1800).put("w", 550).put("h", 580)
            .put("rotation", 0).put("furnitureTemplateId", "chair-office").put("layoutRole", "seat");
        // 高管桌台面深 768、侧翼从 x=2450 起，内角放椅不算重叠
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        chair.put("x", 2500);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void acceptsValidAndTouchingFurniture() throws Exception {
        ArrayNode objects = scene();
        objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true).put("x", 4800).put("y", 2000).put("w", 550).put("h", 580).put("rotation", 0).put("furnitureTemplateId", "chair-meeting");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void checksCurvedMeetingTableAndSeatAgainstTheirPlanGeometry() throws Exception {
        ArrayNode objects = scene();
        ObjectNode table = (ObjectNode) objects.get(1);
        table.put("furnitureTemplateId", "table-conference-racetrack").put("x", 1000).put("y", 1500).put("w", 6000).put("h", 3000);
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("furnitureTemplateId", "chair-meeting-upholstered").put("x", 850).put("y", 1400).put("w", 600).put("h", 630).put("rotation", 315);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "曲线端角的外包框可相交");
        chair.put("x", 1400).put("y", 1800);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        chair.put("x", 850).put("y", 1400);
        table.put("w", 2500);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }

    @Test void observerChairsDoNotCountTowardsMainMeetingSeats() throws Exception {
        ArrayNode objects = scene();
        ((ObjectNode) objects.get(0).path("layoutPreferences")).put("targetSeats", 1);
        ObjectNode chair = objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 2500).put("y", 3400).put("w", 480).put("h", 520).put("rotation", 0).put("furnitureTemplateId", "chair-meeting-observer");
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        chair.put("furnitureTemplateId", "chair-meeting-arm");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void mixedLayoutUsesOfficeSeatsAndSymmetricBundleClearance() throws Exception {
        ArrayNode objects = scene();
        ObjectNode prefs = (ObjectNode) objects.get(0).path("layoutPreferences");
        prefs.put("targetSeats", 1).putObject("mixed").putObject("spacing").put("wallMm", 0).put("aisleMm", 900).put("gapMm", 0);
        ((ObjectNode) objects.get(1)).put("furnitureTemplateId", "desk-manager").put("mixedBundleId", "office");
        objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 2500).put("y", 3400).put("w", 550).put("h", 580).put("rotation", 0)
            .put("furnitureTemplateId", "chair-office").put("layoutRole", "seat").put("mixedBundleId", "office");
        ObjectNode cabinet = objects.addObject().put("id", "S").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 5700).put("y", 2000).put("w", 1000).put("h", 350).put("rotation", 0)
            .put("furnitureTemplateId", "cabinet-entry").put("layoutRole", "primary").put("mixedBundleId", "storage");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        cabinet.put("x", 5690);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        cabinet.put("x", 5700);
        prefs.put("targetSeats", 2);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        prefs.put("targetSeats", 0).put("objective", "fixed-quantity").put("fixedQuantity", 2);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void acceptsFurnitureAcrossSpaceTypes() throws Exception {
        ArrayNode objects = scene(); ((ObjectNode) objects.get(1)).put("furnitureTemplateId", "desk-l");
        ((ObjectNode) objects.get(0).path("layoutPreferences")).put("targetSeats", 1);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void acceptsGenericQuantityAndMeetingFurnitureOutsideMeetingRooms() throws Exception {
        ArrayNode objects = scene();
        ((ObjectNode) objects.get(0).path("layoutPreferences")).put("targetSeats", 1);
        ObjectNode item = (ObjectNode) objects.get(1);
        item.put("furnitureTemplateId", "cabinet-mobile");
        item.putObject("layoutSettings").put("layoutContext", "other");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(0).path("layoutPreferences")).put("targetSeats", 2);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ArrayNode office = scene();
        ((ObjectNode) office.get(0)).put("zoneType", "OPEN_OFFICE");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(office));
    }
    @Test void allowsDeskSeatSideWarnings() throws Exception {
        ArrayNode objects = scene();
        ObjectNode desk = (ObjectNode) objects.get(1);
        desk.put("furnitureTemplateId", "desk-straight").put("w", 1200).put("h", 600).put("x", 0).put("y", 2000).put("rotation", 0);
        desk.putObject("layoutSettings").putObject("spacing").put("wallMm", 800).put("aisleMm", 900);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("y", 0).put("rotation", 180);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "座椅侧净空仅提醒，不阻止确认");
    }
    @Test void allowsCornerDeskWarnings() throws Exception {
        ArrayNode objects = scene();
        ObjectNode desk = (ObjectNode) objects.get(1);
        desk.put("furnitureTemplateId", "desk-l").put("w", 1400).put("h", 1400).put("x", 0).put("y", 2000).put("rotation", 0);
        desk.putObject("layoutSettings").putObject("spacing").put("wallMm", 560).put("aisleMm", 0);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("mirrorX", true);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void allowsSeatMarginWarnings() throws Exception {
        ArrayNode objects = scene();
        ((ObjectNode) objects.get(1)).put("layoutRole", "seat").put("furnitureTemplateId", "chair-office").put("w", 600).put("h", 600).put("x", 0).put("y", 2000);
        ((ObjectNode) objects.get(1)).putObject("layoutSettings").putObject("spacing").put("wallMm", 300).put("aisleMm", 900);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("x", 1000);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void rejectsExclusionOverlapAndOutOfBounds() throws Exception {
        ArrayNode objects = scene();
        ((ArrayNode) objects.get(0).path("layoutPreferences").path("exclusions")).addObject().put("x", 2000).put("y", 2000).put("w", 1000).put("h", 1000);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        final ArrayNode outside = scene(); ((ObjectNode) outside.get(1)).put("x", 7500);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(outside));
    }
    @Test void rejectsConfirmedFurnitureOverlappingSpatialObstacle() throws Exception {
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "COL-1").put("kind", "COLUMN").put("spaceId", "R").put("excludesFloorArea", true);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        geometry.putArray("outer").addArray().add(2200).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2600);
        geometry.withArray("outer").addArray().add(2200).add(-2600);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("layoutConfirmed", false);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void acceptsConfirmedFurnitureOverlappingWindowAnnotation() throws Exception {
        // 窗为标注型约束（GEOM-015）：与柱同位置同尺寸也不参与排布避让，已确认排版可保存
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "WIN-1").put("kind", "WINDOW").put("spaceId", "R").put("excludesFloorArea", false);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        geometry.putArray("outer").addArray().add(2200).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2600);
        geometry.withArray("outer").addArray().add(2200).add(-2600);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void acceptsConfirmedFurnitureOverlappingDoorOpeningLine() throws Exception {
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "OPENING-1").put("kind", "DOOR_OPENING").put("spaceId", "R").put("excludesFloorArea", false);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        geometry.putArray("outer").addArray().add(2200).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2600);
        geometry.withArray("outer").addArray().add(2200).add(-2600);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void rejectsConfirmedFurnitureInsideSlidingDoorClearance() throws Exception {
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "SLIDING-1").put("kind", "SLIDING_DOOR").put("spaceId", "R").put("excludesFloorArea", false);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        geometry.putArray("outer").addArray().add(2200).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2200);
        geometry.withArray("outer").addArray().add(2600).add(-2600);
        geometry.withArray("outer").addArray().add(2200).add(-2600);
        BusinessException ex = assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        assertTrue(ex.getMessage().contains("入口或禁放区"));
    }
    @Test void rejectsConfirmedFurnitureInsideDoubleDoorSwing() throws Exception {
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "DOUBLE-1").put("kind", "DOUBLE_DOOR").put("spaceId", "R").put("excludesFloorArea", false);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        ArrayNode outer = geometry.putArray("outer");
        outer.addArray().add(1600).add(-2000);
        outer.addArray().add(1600).add(-2800);
        outer.addArray().add(2400).add(-2800);
        outer.addArray().add(2400).add(-2001);
        outer.addArray().add(3200).add(-2800);
        outer.addArray().add(3200).add(-2000);
        BusinessException ex = assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        assertTrue(ex.getMessage().contains("入口或禁放区"));
    }
    @Test void acceptsWallAttachedWindowLineAnnotation() throws Exception {
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "WIN-LINE").put("kind", "WINDOW").put("spaceId", "R").put("excludesFloorArea", false);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        // 1mm 标注带跨墙中线，不代表真实窗厚，不阻挡已确认排版。
        ArrayNode ring = geometry.putArray("outer");
        ring.addArray().add(-0.5).add(-1000);
        ring.addArray().add(-0.5).add(-2400);
        ring.addArray().add(0.5).add(-2400);
        ring.addArray().add(0.5).add(-1000);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void validatesDoorSectorInsteadOfItsBoundingBox() throws Exception {
        ArrayNode objects = scene();
        ObjectNode obstacle = ((ObjectNode) objects.get(0)).putArray("obstacles").addObject();
        obstacle.put("obstacleId", "DOOR-1").put("kind", "DOOR_CLEARANCE").put("spaceId", "R").put("excludesFloorArea", false);
        ObjectNode geometry = obstacle.putObject("geometry").put("type", "POLYGON").put("coordinateSystem", "WORLD_MM");
        ArrayNode outer = geometry.putArray("outer");
        outer.addArray().add(0).add(0);
        for (int index = 0; index <= 16; index++) {
            double angle = index * Math.PI / 32;
            outer.addArray().add(1000 * Math.cos(angle)).add(-1000 * Math.sin(angle));
        }
        ObjectNode outsideArc = objects.addObject().put("id", "OUTSIDE-ARC").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true).put("x", 900).put("y", 500).put("w", 100).put("h", 100).put("rotation", 0).put("furnitureTemplateId", "cabinet-mobile");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        outsideArc.put("x", 100).put("y", 100);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void rejectsSeatShortfallButRetainsEditableDraft() throws Exception {
        ArrayNode objects = scene(); ((ObjectNode) objects.get(0).path("layoutPreferences")).put("targetSeats", 60);
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("layoutConfirmed", false);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    /** GEOM-016 布置区夹具：canvasRect 为画布坐标（Y 向下），polygonMm 存世界毫米 Y 向上。 */
    private ObjectNode addLayoutRegion(ArrayNode objects, String id, boolean enabled, double x, double y, double w, double h) {
        return addLayoutRegionRing(objects, id, enabled, new double[][]{{x, -y}, {x + w, -y}, {x + w, -(y + h)}, {x, -(y + h)}});
    }
    private ObjectNode addLayoutRegionRing(ArrayNode objects, String id, boolean enabled, double[][] worldRing) {
        ObjectNode zone = (ObjectNode) objects.get(0);
        if (!zone.has("layoutRegions")) zone.putArray("layoutRegions");
        ObjectNode region = ((ArrayNode) zone.path("layoutRegions")).addObject();
        region.put("regionId", id).put("spaceId", "R").put("name", id).put("enabled", enabled).put("visible", true);
        ArrayNode polygon = region.putArray("polygonMm");
        for (double[] point : worldRing) polygon.addArray().add(point[0]).add(point[1]);
        return region;
    }
    @Test void layoutRegionsDoNotRestrictConfirmedFurnitureInsideRoom() throws Exception {
        ArrayNode objects = scene();
        addLayoutRegion(objects, "RG-1", true, 4000, 4000, 3000, 1500);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "家具完全在泡泡图外但位于房间内，可保存");
        ((ObjectNode) objects.get(1)).put("x", 3900).put("y", 4200).put("w", 1200).put("h", 800);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "家具跨越泡泡图边缘但位于房间内，可保存");
        ((ObjectNode) objects.get(1)).put("x", 7900);
        BusinessException error = assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        assertEquals("已确认家具超出空间轮廓", error.getMessage(), "真实房间边界仍然生效");
    }
    @Test void disabledLayoutRegionsKeepWholeRoomPlacement() throws Exception {
        ArrayNode objects = scene();
        addLayoutRegion(objects, "RG-1", false, 4000, 4000, 3000, 1500);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "停用泡泡图不影响全房间行为");
    }
    @Test void layoutRegionGeometryAndOwnershipDoNotRejectConfirmedLayout() throws Exception {
        ArrayNode objects = scene();
        addLayoutRegion(objects, "RG-A", true, 500, 500, 2000, 1500);
        addLayoutRegionRing(objects, "RG-L", true, new double[][]{{0, 0}, {4000, 0}, {4000, -2000}, {2000, -2000}, {2000, -4000}, {0, -4000}});
        ObjectNode malformed = addLayoutRegion(objects, "RG-BAD", true, 4000, 4000, 3000, 1500);
        ((ArrayNode) malformed.path("polygonMm")).removeAll();
        malformed.putArray("polygonMm").addArray().add(1).add(1);
        addLayoutRegion(objects, "RG-X", true, 4000, 4000, 3000, 1500).put("spaceId", "ELSEWHERE");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "泡泡图形状、畸形标注和归属不再参与家具边界核验");
    }
    @Test void allowsChairActivityAndWallMarginWarnings() throws Exception {
        ArrayNode objects = scene();
        ((ObjectNode) objects.get(0).path("layoutPreferences")).put("seatClearanceMm", 400);
        objects.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true).put("layoutRole", "seat").put("x", 3000).put("y", 3300).put("w", 550).put("h", 580).put("rotation", 0).put("furnitureTemplateId", "chair-meeting");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects), "椅子活动区仅提醒，不阻止确认");
        ArrayNode wall = scene();
        ((ObjectNode) wall.get(1)).put("x", 50).putObject("layoutSettings").putObject("spacing").put("wallMm", 300);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(wall));
        ((ObjectNode) wall.get(1)).put("x", 2000).put("y", 6000 - 1200 - 200);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(wall));
    }

    private ObjectNode addChannel(ArrayNode objects, String orientation, double offset, double width) {
        return ((ObjectNode) objects.get(0).path("layoutPreferences")).putArray("channels").addObject()
            .put("id", "CH-1").put("orientation", orientation).put("offsetMm", offset).put("widthMm", width);
    }
    @Test void rejectsConfirmedFurnitureBlockingChannel() throws Exception {
        ArrayNode objects = scene();
        addChannel(objects, "vertical", 3000, 900); // 禁放带 [3000,3900]×全高，桌子 2000..4800 压占
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("layoutConfirmed", false); // 草稿未确认不受通道约束
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
    }
    @Test void acceptsFurnitureBesideChannelAndRejectsClearanceExpansion() throws Exception {
        ArrayNode objects = scene();
        addChannel(objects, "vertical", 3000, 900);
        ((ObjectNode) objects.get(1)).put("x", 200); // 200..3000 与禁放带贴边，允许
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ArrayNode expanded = scene();
        addChannel(expanded, "vertical", 3000, 900).put("clearanceMm", 300); // 扩展带 [2700,4200]
        ((ObjectNode) expanded.get(1)).put("x", 200); // 200..3000 压占扩展带
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(expanded));
    }
    @Test void fromSecondRowChannelExemptsSavedFirstBlockOnly() throws Exception {
        ArrayNode objects = scene();
        addChannel(objects, "vertical", 3000, 900).put("fromSecondRow", true);
        ObjectNode table = (ObjectNode) objects.get(1);
        table.put("y", 1000); // 首排 y 1000..2200
        table.putObject("layoutSettings").put("firstBlockDepthMm", 2500); // 禁放带从 y=2500 起
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        objects.addObject().put("id", "T2").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true).put("x", 2000).put("y", 3000).put("w", 2800).put("h", 1200).put("rotation", 0).put("furnitureTemplateId", "table-conference-rect");
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects)); // 二排起之后的家具仍不得压占
        ArrayNode noDepth = scene();
        addChannel(noDepth, "vertical", 3000, 900).put("fromSecondRow", true); // 无首排深度记录按全深从严
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(noDepth));
    }
    @Test void horizontalChannelBlocksRowsAndInvalidChannelsIgnored() throws Exception {
        ArrayNode objects = scene();
        addChannel(objects, "horizontal", 3000, 900); // 禁放带 y 3000..3900
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ((ObjectNode) objects.get(1)).put("y", 4200); // 4200..5400 避开通道带
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        ArrayNode invalid = scene();
        addChannel(invalid, "vertical", 3000, 0); // 宽度非法，与前端一致跳过
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(invalid));
    }
    @Test void channelEndpointBreaksBoundTheTravelSpan() throws Exception {
        ArrayNode objects = scene();
        addChannel(objects, "vertical", 3000, 900).put("startMm", 4000); // 禁放带 [3000,3900]×y4000..6000，桌子 y 2000..3200 在留断范围外
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        objects.addObject().put("id", "T2").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true).put("x", 3000).put("y", 4200).put("w", 900).put("h", 1000).put("rotation", 0).put("furnitureTemplateId", "table-conference-rect");
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects)); // 留断范围内仍不得压占
        ArrayNode ending = scene();
        addChannel(ending, "vertical", 3000, 900).put("endMm", 2500); // 禁放带 y 0..2500，桌子 y 2000..3200 压占
        assertThrows(BusinessException.class, () -> OfficeLayoutValidationPolicy.requireConfirmedValid(ending));
        ArrayNode horizontal = scene();
        addChannel(horizontal, "horizontal", 3000, 900).put("startMm", 5000); // 横向禁放带 x 5000..8000，桌子 x 2000..4800 不在范围
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(horizontal));
        ArrayNode inverted = scene();
        addChannel(inverted, "vertical", 3000, 900).put("startMm", 5000).put("endMm", 1000); // 起点大于终点：无有效带，与前端一致跳过
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(inverted));
    }

    private ObjectNode addFireFacility(ArrayNode objects, Double clearanceMm, boolean confirmed) {
        ObjectNode zone = (ObjectNode) objects.get(0);
        ArrayNode facilities = zone.withArray("facilities");
        ObjectNode facility = facilities.addObject()
            .put("facilityId", "FIRE-1").put("kind", "FIRE_FACILITY").put("spaceId", "R")
            .put("shape", "polygon").put("visible", true).put("source", "MANUAL");
        // 世界毫米 Y 向上：画布 x=2000..2800、y=2000..2600 的消防设备占地。
        var points = facility.putArray("pointsMm");
        points.addArray().add(2000).add(-2000);
        points.addArray().add(2800).add(-2000);
        points.addArray().add(2800).add(-2600);
        points.addArray().add(2000).add(-2600);
        if (clearanceMm != null) facility.put("clearanceMm", clearanceMm);
        if (confirmed) facility.put("clearanceConfirmed", true);
        return facility;
    }

    @Test void confirmedFireClearanceBlocksRestrictedFurnitureButAllowsChair() throws Exception {
        ArrayNode objects = scene();
        addFireFacility(objects, 900.0, true);
        BusinessException error = assertThrows(BusinessException.class,
            () -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));
        assertTrue(error.getMessage().contains("消防净空"), error.getMessage());

        ((ObjectNode) objects.get(1)).put("x", 5000).put("y", 4500);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(objects));

        ArrayNode chairScene = scene();
        chairScene.remove(1);
        addFireFacility(chairScene, 900.0, true);
        chairScene.addObject().put("id", "C").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 2000).put("y", 2000).put("w", 550).put("h", 580).put("rotation", 0)
            .put("furnitureTemplateId", "chair-meeting").put("layoutRole", "seat");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(chairScene));

        ArrayNode templateChairScene = scene();
        templateChairScene.remove(1);
        addFireFacility(templateChairScene, 900.0, true);
        templateChairScene.addObject().put("id", "C2").put("kind", "furniture").put("zoneId", "R").put("layoutConfirmed", true)
            .put("x", 2000).put("y", 2000).put("w", 650).put("h", 650).put("rotation", 0)
            .put("furnitureTemplateId", "chair-office");
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(templateChairScene),
            "无 layoutRole 的座椅模板同样允许进入消防净空");
    }

    @Test void hintOrMissingFireClearanceDoesNotBlockConfirmation() throws Exception {
        ArrayNode legacy = scene();
        addFireFacility(legacy, 900.0, false);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(legacy), "历史提示型净空仅提示不阻断");

        ArrayNode unflagged = scene();
        addFireFacility(unflagged, 900.0, false).put("clearanceConfirmed", false);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(unflagged));

        ArrayNode missing = scene();
        addFireFacility(missing, null, true);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(missing), "无可信尺寸按仅提示处理");

        ArrayNode invalid = scene();
        addFireFacility(invalid, 0.0, true);
        assertDoesNotThrow(() -> OfficeLayoutValidationPolicy.requireConfirmedValid(invalid), "非正数净空不是可信尺寸");
    }
}
