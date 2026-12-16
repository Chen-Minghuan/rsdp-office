package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.dto.SpaceReviewConfirmRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class OfficeSpaceReviewServiceTest {

    private final ObjectMapper json = new ObjectMapper();
    private final List<OfficeCanvas> canvases = new ArrayList<>();
    private OfficeCanvasMapper canvasMapper;
    private OfficeProjectAccessService access;
    private CurrentUserService currentUser;
    private OfficeSpaceReviewService reviewService;
    private OfficeService officeService;

    @BeforeEach void setup() {
        canvases.clear();
        canvasMapper = mock(OfficeCanvasMapper.class);
        when(canvasMapper.insert(any(OfficeCanvas.class))).thenAnswer(call -> {
            OfficeCanvas canvas = call.getArgument(0);
            if (canvas.getCanvasId() == null) {
                canvas.setCanvasId((long) (canvases.size() + 1));
            }
            if (canvas.getCreatedAt() == null) {
                canvas.setCreatedAt(LocalDateTime.now());
            }
            canvases.add(canvas);
            return 1;
        });
        when(canvasMapper.selectList(any())).thenAnswer(call -> {
            List<OfficeCanvas> sorted = new ArrayList<>(canvases);
            sorted.sort((a, b) -> {
                int byTime = b.getCreatedAt().compareTo(a.getCreatedAt());
                return byTime != 0 ? byTime : Long.compare(b.getCanvasId() == null ? 0 : b.getCanvasId(), a.getCanvasId() == null ? 0 : a.getCanvasId());
            });
            return sorted.isEmpty() ? List.of() : List.of(sorted.get(0));
        });
        OfficeProjectService projects = mock(OfficeProjectService.class);
        access = mock(OfficeProjectAccessService.class);
        currentUser = mock(CurrentUserService.class);
        OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
        reviewService = new OfficeSpaceReviewService(projects, access, currentUser, canvasMapper, locks, json);
        officeService = new OfficeService(locks, projects, access, canvasMapper, mock(OfficeCartMapper.class),
            mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class), mock(OfficeCatalogLinks.class), json, mock(LocalOfficeProductCatalog.class));
    }

    private String zone(String id, double origin) {
        return zone(id, origin, 4000, 3000);
    }

    private String zone(String id, double origin, double width, double height) {
        return """
            {"id":"%s","kind":"zone","x":%f,"y":%f,"w":%f,"h":%f,"name":"会议室","zoneType":"MEETING_ROOM",
             "reviewUnit":"mm","polygon":[[%f,%f],[%f,%f],[%f,%f],[%f,%f]]}
            """.formatted(id, origin, origin, width, height, origin, origin,
            origin + width, origin, origin + width, origin + height, origin, origin + height);
    }

    private void seedCanvas(String objectsJson, int revision) {
        OfficeCanvas canvas = new OfficeCanvas();
        canvas.setProjectId("F1");
        canvas.setRevision(revision);
        canvas.setMode("overview");
        canvas.setObjectsJson(objectsJson);
        canvas.setFilesJson("[]");
        canvas.setBlank(false);
        // 固定基准时间 + 修订号秒偏移：低时钟精度环境下两次 now() 可能相等导致降序排序不稳定
        canvas.setCreatedAt(LocalDateTime.of(2026, 1, 1, 0, 0).plusSeconds(revision));
        canvases.add(canvas);
    }

    private SpaceReviewConfirmRequest base(int revision) {
        SpaceReviewConfirmRequest request = new SpaceReviewConfirmRequest();
        request.setBaseCanvasRevision(revision);
        return request;
    }

    @Test void confirmIssuesServerSideCredentialAndNewRevision() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        var result = reviewService.confirm("F1", "Z1", base(3));
        assertEquals("CONFIRMED", result.getStatus());
        assertEquals(4, result.getCanvasRevision());
        assertEquals(3, result.getConfirmedCanvasRevision());
        assertNotNull(result.getConfirmedAt());

        OfficeCanvas saved = canvases.get(1);
        assertEquals(4, saved.getRevision());
        JsonNode zoneNode = json.readTree(saved.getObjectsJson()).get(0);
        JsonNode rc = zoneNode.path("reviewConfirmation");
        assertEquals("CONFIRMED", rc.path("status").asText());
        assertTrue(rc.path("confirmedGeometry").isObject());
        assertEquals(4000.0, rc.path("confirmedGeometry").path("polygon").get(1).get(0).asDouble());
    }

    @Test void confirmRequiresExactBaseRevision() {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        assertEquals("画布版本已过期（当前修订 3），请刷新后重新确认", assertThrows(BusinessException.class,
            () -> reviewService.confirm("F1", "Z1", base(2))).getMessage());
        assertEquals(1, canvases.size());
    }

    @Test void repeatConfirmOnUnchangedSpaceIsIdempotent() {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirm("F1", "Z1", base(3));
        var again = reviewService.confirm("F1", "Z1", base(4));
        assertEquals(4, again.getCanvasRevision());
        assertEquals("CONFIRMED", again.getStatus());
        assertEquals(2, canvases.size());
    }

    @Test void confirmRejectsMissingSpaceUncalibratedAndMissingCanvas() {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        assertEquals("空间不存在或已被删除", assertThrows(BusinessException.class,
            () -> reviewService.confirm("F1", "Z9", base(3))).getMessage());

        seedCanvas("[{\"id\":\"Z2\",\"kind\":\"zone\",\"x\":0,\"y\":0,\"w\":1,\"h\":1,\"name\":\"未校准\",\"zoneType\":\"OTHER\"}]", 4);
        assertEquals("请先校准空间的实际尺寸", assertThrows(BusinessException.class,
            () -> reviewService.confirm("F1", "Z2", base(4))).getMessage());

        canvases.clear();
        assertEquals("画布尚未保存，请先保存空间后再确认复核", assertThrows(BusinessException.class,
            () -> reviewService.confirm("F1", "Z1", base(1))).getMessage());
    }

    @Test void confirmAllSignsEveryValidZoneInOneRevision() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 10000) + "]", 3);
        var result = reviewService.confirmAll("F1", base(3));
        assertEquals(4, result.getCanvasRevision());
        assertEquals(2, result.getConfirmed().size());
        assertEquals(0, result.getAlreadyConfirmed().size());
        assertEquals(0, result.getFailed().size());
        assertEquals(2, canvases.size());

        JsonNode saved = json.readTree(canvases.get(1).getObjectsJson());
        assertEquals("CONFIRMED", saved.get(0).path("reviewConfirmation").path("status").asText());
        assertEquals("CONFIRMED", saved.get(1).path("reviewConfirmation").path("status").asText());
    }

    @Test void confirmAllSkipsConfirmedAndReportsInvalidZones() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 10000) + "]", 3);
        reviewService.confirm("F1", "Z1", base(3));

        var request = new SaveCanvasRequest();
        request.setProjectId("F1");
        request.setMode("overview");
        request.setRevision(5);
        request.setObjects(List.of(
            json.readTree(zone("Z1", 0)),
            json.readTree(zone("Z2", 10000)),
            json.readTree("{\"id\":\"Z3\",\"kind\":\"zone\",\"x\":0,\"y\":0,\"w\":1,\"h\":1,\"name\":\"未校准\",\"zoneType\":\"OTHER\"}")));
        officeService.saveCanvas(request);

        var result = reviewService.confirmAll("F1", base(5));
        assertEquals(6, result.getCanvasRevision());
        assertEquals(1, result.getConfirmed().size());
        assertEquals("Z2", result.getConfirmed().get(0).getSpaceId());
        assertEquals(1, result.getAlreadyConfirmed().size());
        assertEquals("Z1", result.getAlreadyConfirmed().get(0).getSpaceId());
        assertEquals(1, result.getFailed().size());
        assertEquals("Z3", result.getFailed().get(0).getSpaceId());
        assertEquals("未校准", result.getFailed().get(0).getSpaceName());
        assertEquals("请先校准空间的实际尺寸", result.getFailed().get(0).getReason());
    }

    @Test void confirmAllIsIdempotentWhenNothingToConfirm() {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirmAll("F1", base(3));
        var again = reviewService.confirmAll("F1", base(4));
        assertEquals(4, again.getCanvasRevision());
        assertEquals(0, again.getConfirmed().size());
        assertEquals(1, again.getAlreadyConfirmed().size());
        assertEquals(2, canvases.size());
    }

    @Test void confirmAllRequiresBaseRevisionAndZones() {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        assertEquals("画布版本已过期（当前修订 3），请刷新后重新确认", assertThrows(BusinessException.class,
            () -> reviewService.confirmAll("F1", base(2))).getMessage());

        seedCanvas("[]", 4);
        assertEquals("请先识别或创建空间", assertThrows(BusinessException.class,
            () -> reviewService.confirmAll("F1", base(4))).getMessage());
    }

    @Test void enteringDesignRequiresTargetZoneReviewConfirmed() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 10000) + "]", 3);
        var enter = new SaveCanvasRequest();
        enter.setProjectId("F1");
        enter.setMode("design");
        enter.setDesignZoneId("Z1");
        enter.setRevision(4);
        enter.setObjects(List.of(json.readTree(zone("Z1", 0)), json.readTree(zone("Z2", 10000))));
        assertEquals("当前空间尚未完成复核确认，请先复核该空间后再进入房间",
            assertThrows(BusinessException.class, () -> officeService.saveCanvas(enter)).getMessage());

        reviewService.confirm("F1", "Z1", base(3));
        enter.setRevision(4);
        var saved = officeService.saveCanvas(enter);
        assertEquals("design", saved.getMode());
    }

    @Test void designContinuationSaveIsNotBlockedByStaleConfirmationButReloadDowngrades() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirmAll("F1", base(3));
        var enter = new SaveCanvasRequest();
        enter.setProjectId("F1");
        enter.setMode("design");
        enter.setDesignZoneId("Z1");
        enter.setRevision(4);
        enter.setObjects(List.of(json.readTree(zone("Z1", 0))));
        officeService.saveCanvas(enter);

        var continueDesign = new SaveCanvasRequest();
        continueDesign.setProjectId("F1");
        continueDesign.setMode("design");
        continueDesign.setDesignZoneId("Z1");
        continueDesign.setRevision(5);
        continueDesign.setObjects(List.of(json.readTree(zone("Z1", 0, 4500, 3000))));
        officeService.saveCanvas(continueDesign);
        OfficeCanvas stored = canvases.get(canvases.size() - 1);
        assertEquals("design", stored.getMode());
        JsonNode staleZone = json.readTree(stored.getObjectsJson()).get(0);
        assertEquals("STALE", staleZone.path("reviewConfirmation").path("status").asText());

        var reloaded = officeService.getCanvas("F1");
        assertEquals("overview", reloaded.getMode());
        assertNull(reloaded.getDesignZoneId());
    }

    @Test void designContinuationSaveAfterStalePersistedIsNotGated() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirmAll("F1", base(3));
        var enter = new SaveCanvasRequest();
        enter.setProjectId("F1");
        enter.setMode("design");
        enter.setDesignZoneId("Z1");
        enter.setRevision(4);
        enter.setObjects(List.of(json.readTree(zone("Z1", 0))));
        officeService.saveCanvas(enter);

        // 排版模式内改动几何（如放门洞净空）：保存成功，凭据置 STALE 并落库。
        var changeGeometry = new SaveCanvasRequest();
        changeGeometry.setProjectId("F1");
        changeGeometry.setMode("design");
        changeGeometry.setDesignZoneId("Z1");
        changeGeometry.setRevision(5);
        changeGeometry.setObjects(List.of(json.readTree(zone("Z1", 0, 4500, 3000))));
        officeService.saveCanvas(changeGeometry);
        assertEquals("STALE", json.readTree(canvases.get(canvases.size() - 1).getObjectsJson())
            .get(0).path("reviewConfirmation").path("status").asText());

        // STALE 落库后的继续保存（排版/选品同步）：不得被进入门禁误拦——
        // 读取投影会把失效 design 降级为 overview，阶段判断须用库内原始 mode。
        var continueDesign = new SaveCanvasRequest();
        continueDesign.setProjectId("F1");
        continueDesign.setMode("design");
        continueDesign.setDesignZoneId("Z1");
        continueDesign.setRevision(6);
        continueDesign.setObjects(List.of(json.readTree(zone("Z1", 0, 4500, 3000))));
        officeService.saveCanvas(continueDesign);
        OfficeCanvas stored = canvases.get(canvases.size() - 1);
        assertEquals("design", stored.getMode());
        JsonNode zoneNode = json.readTree(stored.getObjectsJson()).get(0);
        assertEquals("STALE", zoneNode.path("reviewConfirmation").path("status").asText());
    }

    @Test void saveCanvasStripsForgedConfirmation() throws Exception {
        var request = new SaveCanvasRequest();
        request.setProjectId("F1");
        request.setMode("overview");
        request.setRevision(1);
        request.setObjects(List.of(json.readTree(zone("Z1", 0).replace("}",
            ",\"reviewConfirmation\":{\"status\":\"CONFIRMED\",\"confirmedByUserId\":\"FORGED\"}}"))));
        officeService.saveCanvas(request);
        JsonNode saved = json.readTree(canvases.get(0).getObjectsJson()).get(0);
        assertTrue(saved.path("reviewConfirmation").isMissingNode());
    }

    @Test void confirmAllowsZoneOverlappingAnotherZone() {
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 2000) + "]", 3);
        var result = reviewService.confirm("F1", "Z1", base(3));
        assertEquals("CONFIRMED", result.getStatus());
        assertEquals(2, canvases.size());
    }

    @Test void confirmAllAllowsOverlappingZones() {
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 2000) + "," + zone("Z3", 20000) + "]", 3);
        var result = reviewService.confirmAll("F1", base(3));
        assertEquals(4, result.getCanvasRevision(), "全部空间确认成功");
        assertEquals(3, result.getConfirmed().size());
        assertEquals(0, result.getFailed().size());
    }

    @Test void confirmAllowsAdjacentZonesSharingAnEdge() {
        // Z1 占 (0,0,4000,3000)，Z2 占 (4000,0,8000,3000)：共用 x=4000 边，零面积交集，不算重叠。
        String adjacent = """
            {"id":"Z2","kind":"zone","x":4000,"y":0,"w":4000,"h":3000,"name":"相邻空间","zoneType":"MEETING_ROOM",
             "reviewUnit":"mm","polygon":[[4000,0],[8000,0],[8000,3000],[4000,3000]]}
            """;
        seedCanvas("[" + zone("Z1", 0) + "," + adjacent + "]", 3);
        var result = reviewService.confirmAll("F1", base(3));
        assertEquals(0, result.getFailed().size());
        assertEquals(2, result.getConfirmed().size());
    }

    @Test void confirmAllowsTinyOverlapWithinTolerance() {
        // Z1 (0,0,4000,3000)，Z2 (3990,0,7990,3000)：重叠带 10mm × 3000mm = 30,000 mm²，
        // Z1 面积 12,000,000 mm²，占比 0.25% < 1% 容差 → 视为可接受接触，复核通过。
        String tiny = """
            {"id":"Z2","kind":"zone","x":3990,"y":0,"w":4000,"h":3000,"name":"隔壁","zoneType":"MEETING_ROOM",
             "reviewUnit":"mm","polygon":[[3990,0],[7990,0],[7990,3000],[3990,3000]]}
            """;
        seedCanvas("[" + zone("Z1", 0) + "," + tiny + "]", 3);
        var result = reviewService.confirmAll("F1", base(3));
        assertEquals(0, result.getFailed().size(), "0.25% 微重叠在容差内");
        assertEquals(2, result.getConfirmed().size());
    }

    @Test void confirmAllowsOverlapBeyondTolerance() {
        // Z1 (0,0,4000,3000)，Z2 (3900,0,7900,3000)：跨空间重叠不再阻断单空间复核。
        String over = """
            {"id":"Z2","kind":"zone","x":3900,"y":0,"w":4000,"h":3000,"name":"隔壁","zoneType":"MEETING_ROOM",
             "reviewUnit":"mm","polygon":[[3900,0],[7900,0],[7900,3000],[3900,3000]]}
            """;
        seedCanvas("[" + zone("Z1", 0) + "," + over + "]", 3);
        var result = reviewService.confirm("F1", "Z1", base(3));
        assertEquals("CONFIRMED", result.getStatus());
    }

    @Test void saveCanvasMarksStaleOnGeometryChangeAndKeepsNameOnlyChange() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirm("F1", "Z1", base(3));

        var renameOnly = new SaveCanvasRequest();
        renameOnly.setProjectId("F1");
        renameOnly.setMode("overview");
        renameOnly.setRevision(5);
        renameOnly.setObjects(List.of(json.readTree(zone("Z1", 0).replace("\"会议室\"", "\"大会议室\""))));
        officeService.saveCanvas(renameOnly);
        JsonNode afterRename = json.readTree(canvases.get(2).getObjectsJson()).get(0);
        assertEquals("CONFIRMED", afterRename.path("reviewConfirmation").path("status").asText());

        var geometryChange = new SaveCanvasRequest();
        geometryChange.setProjectId("F1");
        geometryChange.setMode("overview");
        geometryChange.setRevision(6);
        geometryChange.setObjects(List.of(json.readTree(zone("Z1", 0, 4500, 3000))));
        officeService.saveCanvas(geometryChange);
        JsonNode afterResize = json.readTree(canvases.get(3).getObjectsJson()).get(0);
        assertEquals("STALE", afterResize.path("reviewConfirmation").path("status").asText());

        var revert = new SaveCanvasRequest();
        revert.setProjectId("F1");
        revert.setMode("overview");
        revert.setRevision(7);
        revert.setObjects(List.of(json.readTree(zone("Z1", 0))));
        officeService.saveCanvas(revert);
        JsonNode afterRevert = json.readTree(canvases.get(4).getObjectsJson()).get(0);
        assertEquals("CONFIRMED", afterRevert.path("reviewConfirmation").path("status").asText());
    }

    @Test void pureTranslationKeepsReviewConfirmationAndResizeMarksStale() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirm("F1", "Z1", base(3));

        var move = new SaveCanvasRequest();
        move.setProjectId("F1");
        move.setMode("overview");
        move.setRevision(5);
        move.setObjects(List.of(json.readTree(zone("Z1", 500))));
        officeService.saveCanvas(move);
        JsonNode moved = json.readTree(canvases.get(canvases.size() - 1).getObjectsJson()).get(0);
        assertEquals(500.0, moved.path("x").asDouble());
        assertEquals("CONFIRMED", moved.path("reviewConfirmation").path("status").asText(), "整体平移不改变边框形状或面积");

        var repeated = reviewService.confirm("F1", "Z1", base(5));
        assertEquals(5, repeated.getCanvasRevision(), "平移后的重复复核保持幂等，不签发新修订");
        assertEquals(3, canvases.size());

        var resize = new SaveCanvasRequest();
        resize.setProjectId("F1");
        resize.setMode("overview");
        resize.setRevision(6);
        resize.setObjects(List.of(json.readTree(zone("Z1", 500, 4500, 3000))));
        officeService.saveCanvas(resize);
        JsonNode resized = json.readTree(canvases.get(canvases.size() - 1).getObjectsJson()).get(0);
        assertEquals("STALE", resized.path("reviewConfirmation").path("status").asText(), "边框和面积变化仍使复核失效");

        assertFalse(OfficeSpaceReviewSupport.reviewGeometryEquivalent(
            OfficeSpaceReviewSupport.reviewSnapshot(json, json.readTree(zone("Z1", 0))),
            OfficeSpaceReviewSupport.reviewSnapshot(json, json.readTree(zone("Z1", 0, 8000, 1500)))),
            "面积相同但边框形状不同仍应判定为变化");
    }

    @Test void obstacleChangeDoesNotInvalidateReviewConfirmation() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        reviewService.confirmAll("F1", base(3));

        // 增删改建筑约束（柱/门/窗/禁放区）是设计标注，不应使空间复核失效。
        var withObstacle = new SaveCanvasRequest();
        withObstacle.setProjectId("F1");
        withObstacle.setMode("overview");
        withObstacle.setRevision(5);
        String zoneWithColumn = zone("Z1", 0).replace("}",
            ",\"obstacles\":[{\"obstacleId\":\"C1\",\"kind\":\"COLUMN\",\"spaceId\":\"Z1\",\"excludesFloorArea\":true,"
            + "\"geometry\":{\"type\":\"POLYGON\",\"coordinateSystem\":\"WORLD_MM\",\"outer\":[[100,-100],[200,-100],[200,-200],[100,-200]],\"holes\":[]}}]}");
        withObstacle.setObjects(List.of(json.readTree(zoneWithColumn)));
        officeService.saveCanvas(withObstacle);
        JsonNode zoneNode = json.readTree(canvases.get(canvases.size() - 1).getObjectsJson()).get(0);
        assertEquals("CONFIRMED", zoneNode.path("reviewConfirmation").path("status").asText(), "建筑约束变化不使复核失效");
    }

    @Test void legacyCredentialWithObstacleSnapshotStaysConfirmed() throws Exception {
        // 旧凭据的 confirmedGeometry 带 obstacles：比对前剥离，几何一致则保持 CONFIRMED 且快照被规范化。
        var z = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree(zone("Z1", 0));
        var confirmation = json.createObjectNode().put("status", "CONFIRMED");
        var geometry = OfficeSpaceReviewSupport.snapshot(json, z);
        geometry.set("obstacles", json.readTree("[{\"kind\":\"DOOR_CLEARANCE\"}]"));
        confirmation.set("confirmedGeometry", geometry);
        z.set("reviewConfirmation", confirmation);
        seedCanvas(json.writeValueAsString(json.createArrayNode().add(z)), 3);

        var save = new SaveCanvasRequest();
        save.setProjectId("F1");
        save.setMode("overview");
        save.setRevision(4);
        save.setObjects(List.of(json.readTree(zone("Z1", 0))));
        officeService.saveCanvas(save);
        JsonNode confirmationNode = json.readTree(canvases.get(canvases.size() - 1).getObjectsJson())
            .get(0).path("reviewConfirmation");
        assertEquals("CONFIRMED", confirmationNode.path("status").asText());
        assertTrue(confirmationNode.path("confirmedGeometry").path("obstacles").isMissingNode(), "比对后快照中的 obstacles 已被剥离");
    }

    private JsonNode legacyConfirmedZones(double secondOrigin) throws Exception {
        var objects = json.createArrayNode();
        for (String raw : List.of(zone("Z1", 0), zone("Z2", secondOrigin))) {
            var z = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree(raw);
            var confirmation = json.createObjectNode().put("status", "CONFIRMED");
            confirmation.set("confirmedGeometry", OfficeSpaceReviewSupport.snapshot(json, z));
            z.set("reviewConfirmation", confirmation);
            objects.add(z);
        }
        return objects;
    }

    @Test void batchRechecksLegacyConfirmedOverlapStaysConfirmedAndIdempotent() throws Exception {
        seedCanvas(json.writeValueAsString(legacyConfirmedZones(2000)), 3);
        var result = reviewService.confirmAll("F1", base(3));
        assertEquals(2, result.getAlreadyConfirmed().size());
        assertEquals(0, result.getConfirmed().size());
        assertEquals(0, result.getFailed().size());
        assertEquals(3, result.getCanvasRevision(), "幂等不产生新修订");
        assertEquals(1, canvases.size());
    }

    @Test void legacyOverlapStaysConfirmedOnReadAndCanEnterDesign() throws Exception {
        var objects = legacyConfirmedZones(2000);
        seedCanvas(json.writeValueAsString(objects), 3);
        var displayed = json.valueToTree(officeService.getCanvas("F1").getObjects());
        for (JsonNode z : displayed) assertEquals("CONFIRMED", z.path("reviewConfirmation").path("status").asText());
        assertEquals(1, canvases.size(), "读取不写数据库或新增修订");
        var enter = new SaveCanvasRequest();
        enter.setProjectId("F1");
        enter.setMode("design");
        enter.setDesignZoneId("Z1");
        enter.setRevision(4);
        enter.setObjects(List.of(objects.get(0), objects.get(1)));
        var saved = officeService.saveCanvas(enter);
        assertEquals("design", saved.getMode());
    }

    @Test void resizingNeighborOnlyInvalidatesResizedSpace() throws Exception {
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 10000) + "]", 3);
        reviewService.confirmAll("F1", base(3));
        var change = new SaveCanvasRequest();
        change.setProjectId("F1");
        change.setMode("overview");
        change.setRevision(5);
        change.setObjects(List.of(json.readTree(zone("Z1", 0)), json.readTree(zone("Z2", 10000, 4500, 3000))));
        officeService.saveCanvas(change);
        JsonNode savedZones = json.readTree(canvases.get(canvases.size() - 1).getObjectsJson());
        assertEquals("CONFIRMED", savedZones.get(0).path("reviewConfirmation").path("status").asText(), "未调整的邻室保持有效");
        assertEquals("STALE", savedZones.get(1).path("reviewConfirmation").path("status").asText(), "边框和面积变化后的空间失效");
        var reviewed = reviewService.confirmAll("F1", base(5));
        assertEquals(0, reviewed.getFailed().size());
        assertEquals(1, reviewed.getAlreadyConfirmed().size(), "未变更空间保持原凭据");
        assertEquals(1, reviewed.getConfirmed().size(), "调整后的空间重新复核");
    }

    @Test void recheckingLegacyNonOverlappingCredentialsStaysIdempotent() throws Exception {
        seedCanvas(json.writeValueAsString(legacyConfirmedZones(10000)), 3);
        var result = reviewService.confirmAll("F1", base(3));
        assertEquals(2, result.getAlreadyConfirmed().size());
        assertTrue(result.getFailed().isEmpty());
        assertEquals(3, result.getCanvasRevision());
        assertEquals(1, canvases.size());
    }

    @Test void systemAutoConfirmDistinguishesSourceAndManualUpgradePreservesUserId() throws Exception {
        OfficeUser user = new OfficeUser();
        user.setUserId("U-MANUAL");
        when(currentUser.currentUser()).thenReturn(user);
        seedCanvas("[" + zone("Z1", 0) + "]", 3);

        SpaceReviewConfirmRequest autoReq = base(3);
        autoReq.setConfirmSource("SYSTEM_AUTO");
        var autoResult = reviewService.confirm("F1", "Z1", autoReq);
        assertEquals("SYSTEM_AUTO", autoResult.getConfirmSource());
        assertNull(autoResult.getConfirmedByUserId(), "系统自动核验不伪造人工确认账号");

        // 同一几何下再次用 SYSTEM_AUTO 保持幂等
        SpaceReviewConfirmRequest autoAgain = base(4);
        autoAgain.setConfirmSource("SYSTEM_AUTO");
        var autoIdempotent = reviewService.confirm("F1", "Z1", autoAgain);
        assertEquals(4, autoIdempotent.getCanvasRevision());
        assertEquals("SYSTEM_AUTO", autoIdempotent.getConfirmSource());

        // 显式人工确认可将既有 SYSTEM_AUTO 升级为 MANUAL 并记录操作人
        var manualUpgrade = reviewService.confirm("F1", "Z1", base(4));
        assertEquals(5, manualUpgrade.getCanvasRevision());
        assertEquals("MANUAL", manualUpgrade.getConfirmSource());
        assertEquals("U-MANUAL", manualUpgrade.getConfirmedByUserId());

        // 已有 MANUAL 凭据时，SYSTEM_AUTO 不降级也不覆盖操作人
        SpaceReviewConfirmRequest autoAfterManual = base(5);
        autoAfterManual.setConfirmSource("SYSTEM_AUTO");
        var preserved = reviewService.confirm("F1", "Z1", autoAfterManual);
        assertEquals(5, preserved.getCanvasRevision());
        assertEquals("MANUAL", preserved.getConfirmSource());
        assertEquals("U-MANUAL", preserved.getConfirmedByUserId());

        // 非法来源拒绝
        SpaceReviewConfirmRequest invalid = base(5);
        invalid.setConfirmSource("UNKNOWN");
        assertEquals("无效的复核来源", assertThrows(BusinessException.class,
            () -> reviewService.confirm("F1", "Z1", invalid)).getMessage());
    }

    @Test void batchAutoReviewKeepsManualCredentialAndAllowsExplicitUpgrade() throws Exception {
        OfficeUser originalReviewer = new OfficeUser();
        originalReviewer.setUserId("U-ORIGINAL");
        OfficeUser nextReviewer = new OfficeUser();
        nextReviewer.setUserId("U-NEXT");
        when(currentUser.currentUser()).thenReturn(originalReviewer, nextReviewer);
        seedCanvas("[" + zone("Z1", 0) + "," + zone("Z2", 10000) + "]", 3);
        reviewService.confirm("F1", "Z1", base(3));

        SpaceReviewConfirmRequest autoRequest = base(4);
        autoRequest.setConfirmSource("SYSTEM_AUTO");
        var autoResult = reviewService.confirmAll("F1", autoRequest);
        assertEquals(5, autoResult.getCanvasRevision());
        assertEquals(1, autoResult.getConfirmed().size());
        assertEquals("Z2", autoResult.getConfirmed().get(0).getSpaceId());
        assertEquals("SYSTEM_AUTO", autoResult.getConfirmed().get(0).getConfirmSource());
        assertNull(autoResult.getConfirmed().get(0).getConfirmedByUserId());
        assertEquals(1, autoResult.getAlreadyConfirmed().size());
        assertEquals("Z1", autoResult.getAlreadyConfirmed().get(0).getSpaceId());
        assertEquals("MANUAL", autoResult.getAlreadyConfirmed().get(0).getConfirmSource());
        assertEquals("U-ORIGINAL", autoResult.getAlreadyConfirmed().get(0).getConfirmedByUserId());
        verify(currentUser).currentUser();

        // 普通保存保留服务端来源，忽略请求中的确认字段。
        var save = new SaveCanvasRequest();
        save.setProjectId("F1");
        save.setMode("overview");
        save.setRevision(6);
        save.setObjects(List.of(json.readTree(zone("Z1", 0)), json.readTree(zone("Z2", 10000))));
        officeService.saveCanvas(save);
        JsonNode automaticCredential = json.readTree(canvases.get(3).getObjectsJson()).get(1).path("reviewConfirmation");
        assertEquals("SYSTEM_AUTO", automaticCredential.path("confirmSource").asText());
        assertFalse(automaticCredential.has("confirmedByUserId"));

        var upgrade = reviewService.confirmAll("F1", base(6));
        assertEquals(7, upgrade.getCanvasRevision());
        assertEquals(1, upgrade.getConfirmed().size());
        assertEquals("Z2", upgrade.getConfirmed().get(0).getSpaceId());
        assertEquals("MANUAL", upgrade.getConfirmed().get(0).getConfirmSource());
        assertEquals("U-NEXT", upgrade.getConfirmed().get(0).getConfirmedByUserId());
        assertEquals(1, upgrade.getAlreadyConfirmed().size());
        assertEquals("U-ORIGINAL", upgrade.getAlreadyConfirmed().get(0).getConfirmedByUserId());
    }

    @Test void batchReviewRejectsUnknownSourceWithoutWritingRevision() {
        seedCanvas("[" + zone("Z1", 0) + "]", 3);
        SpaceReviewConfirmRequest request = base(3);
        request.setConfirmSource("UNKNOWN");

        assertEquals("无效的复核来源", assertThrows(BusinessException.class,
            () -> reviewService.confirmAll("F1", request)).getMessage());
        verify(canvasMapper, never()).insert(any(OfficeCanvas.class));
    }

    @Test void automaticReviewRequiresFloorEditPermissionBeforeReadingOrWritingCanvas() {
        SpaceReviewConfirmRequest request = base(3);
        request.setConfirmSource("SYSTEM_AUTO");
        doThrow(new AccessDeniedException("无权编辑项目")).when(access).requireFloorPermission("F1", OfficeProjectPermission.EDIT);

        assertThrows(AccessDeniedException.class, () -> reviewService.confirm("F1", "Z1", request));
        assertThrows(AccessDeniedException.class, () -> reviewService.confirmAll("F1", request));
        verifyNoInteractions(canvasMapper, currentUser);
    }
}
