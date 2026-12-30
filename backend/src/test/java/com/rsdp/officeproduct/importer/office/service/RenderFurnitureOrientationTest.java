package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class RenderFurnitureOrientationTest {
    private ObjectNode item(String template) {
        return JsonNodeFactory.instance.objectNode().put("furnitureTemplateId", template).put("w",1200).put("h",600);
    }

    @ParameterizedTest
    @CsvSource({"chair-office,0,false,正面朝上（0°）", "chair-meeting-mid-back,0,false,正面朝下（180°）",
        "chair-meeting-mid-back,90,true,正面朝右（90°）", "sofa-double,180,false,正面朝下（180°）",
        "cabinet-high,270,false,柜门或抽屉朝左（270°）", "counter-l,-45,false,接待面朝左上（315°）",
        "desk-u,30.25,false,坐人侧朝左下（210.25°）", "desk-l-desk-only,90,true,坐人侧朝右（90°）"})
    void appliesLocalFacingBeforeClockwiseRotation(String template, double rotation, boolean mirrorY, String expected) {
        var source = item(template).put("rotation",rotation).put("mirrorY",mirrorY);
        assertEquals(expected, RenderFurnitureOrientation.from(source).description());
    }

    @Test void keepsWorkstationSidesAndDoesNotInventFronts() {
        for (var template : List.of("desk-pair", "desk-four-open-desk-only", "desk-four-hidden")) {
            assertEquals(List.of(90d,270d), RenderFurnitureOrientation.from(item(template).put("rotation",90)).bearings());
        }
        var pair = item("desk-l-pair");
        assertEquals(List.of(180d), RenderFurnitureOrientation.from(pair).bearings());
        assertEquals(List.of(0d,180d), RenderFurnitureOrientation.from(pair.put("h",2400)).bearings());
        var custom = item("custom").put("mirrorX", true).put("w",2312).put("h",2010);
        custom.putObject("moduleSnapshot").put("kind","y-desk");
        var facing = RenderFurnitureOrientation.from(custom);
        assertEquals(3, facing.bearings().size());
        assertEquals(300, facing.bearings().getFirst(), 1);
        assertEquals(60, facing.bearings().getLast(), 1);
        assertTrue(facing.description().contains("保持左右镜像"));
        for (var template : List.of("table-conference-rect", "coffee-round", "custom")) {
            assertTrue(RenderFurnitureOrientation.from(item(template)).axisOnly());
        }
    }
}
