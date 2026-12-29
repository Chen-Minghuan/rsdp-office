package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.junit.jupiter.api.Assertions.*;

class RenderLayoutSemanticsTest {
    private final ObjectMapper json=new ObjectMapper();

    @Test void meetingRoomProducesTwoStraightRowsAndCenteredHeadChairs() {
        var scene=RenderSpatialControlTest.meetingScene(json);var spatial=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene));
        String text=spatial.manifest().path("layoutSemantics").toString();
        assertTrue(text.contains("对应座椅沿长轴对齐"),text);
        assertTrue(text.contains("F5→F4→F7"),text);assertTrue(text.contains("F6→F1→F3"),text);
        assertTrue(text.contains("相邻中心间距依次1200、1200mm"),text);
        assertTrue(text.contains("3把座椅组成直线一排"),text);
        assertTrue(text.contains("F8位于F2后侧端部"),text);assertTrue(text.contains("F9位于F2前侧端部"),text);
        assertTrue(text.contains("短边中心线偏差0mm"),text);
        assertFalse(text.contains("不得交错") || text.contains("彼此相对"),text);
        assertTrue(spatial.prompt(false, RenderPromptCompilerTest.technicalImages()).contains("两排均与F2的长边平行"));
        assertTrue(text.contains("SIDE_ROW"));assertTrue(text.contains("HEAD_SEAT"));assertTrue(text.contains("productRefs"));
    }

    @Test void irregularFurnitureFallsBackToRelativePositionInsteadOfInventingRows() {
        var scene=RenderSpatialControlTest.meetingScene(json);var items=scene.withArray("furniture");
        for(int i=0;i<items.size();i++) if(!"F2".equals(items.get(i).path("id").asText())) ((com.fasterxml.jackson.databind.node.ObjectNode)items.get(i)).put("layoutRole","other");
        var spatial=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene));String text=spatial.manifest().path("layoutSemantics").toString();
        assertFalse(text.contains("TWO_ROWS"));assertTrue(text.contains("严格保持参考图"));
        assertTrue(spatial.prompt(false, RenderPromptCompilerTest.technicalImages()).contains("严格保持图2"));
    }

    @Test void legacyChairsWithoutLayoutRoleStillProduceGeometryDerivedRows() {
        var scene=RenderSpatialControlTest.meetingScene(json);scene.withArray("furniture").forEach(item->((com.fasterxml.jackson.databind.node.ObjectNode)item).remove("layoutRole"));
        var spatial=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene));String text=spatial.manifest().path("layoutSemantics").toString();
        assertTrue(text.contains("对应座椅沿长轴对齐"),text);assertTrue(text.contains("F5→F4→F7"),text);assertTrue(text.contains("F6→F1→F3"),text);
    }

    private ObjectNode scene() {
        var scene = RenderSpatialControlTest.meetingScene(json);
        scene.withArray("furniture").removeAll();
        return scene;
    }

    private ObjectNode add(ObjectNode scene, String role, double centerX, double centerY) {
        var items = scene.withArray("furniture");
        boolean chair = role.equals("seat");
        int width = chair ? 500 : 2000, depth = chair ? 500 : 1000;
        return items.addObject().put("id", "item" + items.size()).put("label", chair ? "会议椅" : "会议桌")
            .put("layoutRole",role).put("x",centerX-width/2).put("y",centerY-depth/2).put("w",width).put("h",depth).put("rotation",0);
    }

    private ArrayNode checked(ObjectNode scene) {
        var bindings = RenderFurnitureBindings.from(scene);
        var spatial = RenderSpatialControl.prepare(scene,bindings);
        var facts = spatial.manifest().withArray("layoutSemantics");
        var covered = new ArrayList<String>();
        for (var fact : facts) {
            if (fact.has("furnitureRef")) covered.add(fact.path("furnitureRef").asText());
            for (var ref : fact.path("furnitureRefs")) covered.add(ref.asText());
        }
        var seats = spatial.furniture().stream().filter(item -> item.source().path("layoutRole").asText().equals("seat"))
            .map(RenderSpatialControl.FurnitureControl::referenceId).sorted().toList();
        assertEquals(seats, covered.stream().sorted().toList(), facts::toString);
        for (var mode : List.of(RenderPromptMode.TECHNICAL, RenderPromptMode.CONCISE)) {
            String prompt = RenderPromptCompilerTest.compileScene(scene, mode, "AUTO", "");
            for (var fact : facts) {
                String line = fact.path("kind").asText().equals("FALLBACK") ? RenderLayoutSemantics.fallback("图2") : fact.path("description").asText();
                assertTrue(prompt.contains(line), line);
            }
            assertFalse(prompt.contains("面对面") || prompt.contains("彼此相对") || prompt.contains("背靠背") || prompt.contains("不得交错"));
        }
        return facts;
    }

    @Test void adjacentTablesAndRoomWideGroupCannotResolveOwnership() {
        var scene = scene();
        add(scene,"primary",2000,2000);
        add(scene,"primary",5000,2000);
        add(scene,"seat",3500,2000);
        add(scene,"seat",1500,2900);
        add(scene,"seat",2500,2900);
        assertFalse(checked(scene).toString().contains("primaryF"));
        scene.withArray("furniture").forEach(item -> ((ObjectNode)item).put("layoutGroupId","auto:room"));
        assertFalse(checked(scene).toString().contains("primaryF"));
        ((ObjectNode)scene.at("/furniture/0")).put("layoutClusterId","a");
        ((ObjectNode)scene.at("/furniture/2")).put("layoutClusterId","a");
        assertFalse(checked(scene).toString().contains("primaryF"));
    }

    @Test void uniqueClusterStillRequiresGeometryAndRejectsCrossTableRows() {
        var scene = scene();
        add(scene,"primary",2000,2000).put("layoutClusterId","a");
        add(scene,"primary",4400,2000).put("layoutClusterId","b");
        add(scene,"seat",1450,2900).put("layoutClusterId","a");
        var seat = add(scene,"seat",2550,2900).put("layoutClusterId","a");
        assertTrue(checked(scene).toString().contains("SIDE_ROW"));
        seat.put("layoutClusterId","b");
        assertFalse(checked(scene).toString().contains("SIDE_ROW"));
        seat.put("layoutClusterId","a");
        add(scene,"seat",3650,2900).put("layoutClusterId","b");
        add(scene,"seat",4750,2900).put("layoutClusterId","b");
        assertFalse(checked(scene).toString().contains("primaryF"));
    }

    @Test void straightSideIsKeptWhileIsolatedAndNonParallelSeatsFallBackIndividually() {
        var scene = scene();
        add(scene,"primary",3000,2500);
        add(scene,"seat",2500,1600);
        add(scene,"seat",3500,1600);
        add(scene,"seat",2500,3400);
        assertEquals(List.of("SIDE_ROW","SEAT_POSITION"), checked(scene).findValuesAsText("kind"));
        add(scene,"seat",3500,3401.01);
        assertEquals(List.of("SIDE_ROW","SEAT_POSITION","SEAT_POSITION"), checked(scene).findValuesAsText("kind"));
        add(scene,"seat",1700,2500);
        assertEquals(List.of("SIDE_ROW","HEAD_SEAT","SEAT_POSITION","SEAT_POSITION"), checked(scene).findValuesAsText("kind"));
    }

    @ParameterizedTest @ValueSource(doubles = {0,1,1.001,150})
    void endCenteringUsesUnroundedOffsetsAndDoesNotHideOtherSeats(double offset) {
        var scene = scene();
        add(scene,"primary",3000,2500);
        add(scene,"seat",1700,2500 + offset);
        add(scene,"seat",1700,3300);
        var facts = checked(scene);
        assertEquals(List.of("HEAD_SEAT","SEAT_POSITION"), facts.findValuesAsText("kind"));
        assertEquals(offset <= 1, facts.get(0).path("centered").asBoolean());
        assertEquals(offset <= 1, facts.toString().contains("保持端部居中关系"));
        assertEquals(offset > 1, facts.toString().contains("原有偏移"));
    }

    @ParameterizedTest @ValueSource(doubles = {0,90,180})
    void staggeredRowsAreNotRealignedOrAssignedFacing(double rotation) {
        var scene = scene();
        add(scene,"primary",3000,2500);
        for (int center : List.of(2500,3500)) {
            add(scene,"seat",center,1600).put("rotation",rotation);
            add(scene,"seat",center+100,3400).put("rotation",180);
        }
        var facts = checked(scene);
        assertEquals("TWO_ROWS",facts.get(0).path("kind").asText());
        assertFalse(facts.get(0).path("aligned").asBoolean());
        assertTrue(facts.toString().contains("保留原有错位"));
    }

    @Test void depthAxisAndFractionalRotationRemainAccurateAfterMirroring() {
        var scene = scene();
        add(scene,"primary",3000,3000).put("w",1000).put("h",2000).put("x",2500).put("y",2000)
            .put("rotation", -52.5).put("mirrorX", true).put("mirrorY", true);
        double angle = Math.toRadians(37.5);
        for (int offset : List.of(-700,700)) add(scene,"seat",3000+offset*Math.cos(angle)-900*Math.sin(angle),
            3000+offset*Math.sin(angle)+900*Math.cos(angle)).put("rotation",37.5);
        var facts = checked(scene);
        assertEquals(List.of("SIDE_ROW"), facts.findValuesAsText("kind"));
        assertTrue(facts.toString().contains("37.5°"));
    }

    @Test void missingTableOrSeatsAndNonTableFurnitureNeverInventAnOwner() {
        var scene = scene();
        add(scene,"primary",3000,2500).put("label","文件柜");
        assertEquals(List.of("FALLBACK"), checked(scene).findValuesAsText("kind"));
        add(scene,"seat",2500,1600);
        add(scene,"seat",3500,1600);
        assertFalse(checked(scene).toString().contains("primaryF"));
        scene.withArray("furniture").remove(0);
        assertEquals(List.of("SEAT_POSITION","SEAT_POSITION"), checked(scene).findValuesAsText("kind"));
    }
}
