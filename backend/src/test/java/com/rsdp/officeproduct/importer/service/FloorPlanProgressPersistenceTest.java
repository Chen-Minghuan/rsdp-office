package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.request.FloorPlanConfirmRequest;
import com.rsdp.officeproduct.importer.entity.*;
import com.rsdp.officeproduct.importer.mapper.*;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FloorPlanProgressPersistenceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final FloorPlanAnalysisMapper analyses = mock(FloorPlanAnalysisMapper.class);
    private final FloorPlanRoomMapper rooms = mock(FloorPlanRoomMapper.class);
    private final FloorPlanSceneRevisionMapper revisions = mock(FloorPlanSceneRevisionMapper.class);
    private final ImageAssetsMapper assets = mock(ImageAssetsMapper.class);
    private final OfficeDesignFloorMapper floors = mock(OfficeDesignFloorMapper.class);
    private final OfficeProjectAccessService projectAccess = mock(OfficeProjectAccessService.class);
    private final SpaceFunctionalZoneClassifier functionalZones = mock(SpaceFunctionalZoneClassifier.class);
    private final FloorPlanService service = new FloorPlanService(analyses,
        floors, projectAccess, rooms, revisions, assets,
        mock(CadParseClient.class), mock(VisionRecognitionClient.class), mock(FloorPlanDimensionService.class),
        mock(FloorPlanDesignCorrectionService.class), json, new SpatialGeometryService(), functionalZones);
    private FloorPlanAnalysis analysis;
    private FloorPlanSceneRevision revision;

    @BeforeEach void setup() {
        analysis = new FloorPlanAnalysis();
        analysis.setAnalysisId("A"); analysis.setStatus("analyzing"); analysis.setPreviewImageId("PREVIEW");
        analysis.setProjectId("OFLR-1");
        analysis.setLatestAnalysisRevision(1); analysis.setInputMode("image");
        analysis.setRawResult("{\"imageSha256\":\"hash\",\"processing\":{\"stage\":\"RECOGNIZING\"}}");
        revision = new FloorPlanSceneRevision(); revision.setAnalysisId("A"); revision.setAnalysisRevision(1);
        revision.setRevisionStatus("PROCESSING"); revision.setRawResult(analysis.getRawResult());
        var asset = new ImageAssets(); asset.setStorageUrl("http://test/preview.png");
        when(analyses.selectById("A")).thenReturn(analysis);
        when(floors.lockForUse("OFLR-1")).thenReturn("OFLR-1");
        when(revisions.selectByRevision("A", 1)).thenReturn(revision);
        when(assets.selectById("PREVIEW")).thenReturn(asset);
        when(rooms.selectByAnalysisRevision("A", 1)).thenReturn(java.util.List.of());
    }

    @Test void authenticatedUploadRejectsMissingOrUnauthorizedFloorBeforeCreatingTask() {
        doThrow(new AccessDeniedException("无权访问该项目"))
            .when(projectAccess).requireFloorPermission("OFFICE-PROJECT-001", OfficeProjectPermission.EDIT);
        var image = new MockMultipartFile("image", "plan.png", "image/png", new byte[]{1});

        assertEquals("请先选择项目和楼层，再识别图纸", assertThrows(BusinessException.class,
            () -> service.beginBackground(image, null, null, "http://test", 1)).getMessage());
        assertThrows(AccessDeniedException.class,
            () -> service.beginBackground(image, "OFFICE-PROJECT-001", null, "http://test", 1));
        assertThrows(AccessDeniedException.class,
            () -> service.analyze(image, null, null, "OFFICE-PROJECT-001", null, "http://test"));
        verifyNoInteractions(analyses, revisions, rooms, assets);
    }

    @Test void analysisReadAndConfirmationRequireMembershipInItsFloor() {
        doThrow(new AccessDeniedException("无权访问该项目")).when(projectAccess).requireFloorAccess("OFLR-1");
        assertThrows(AccessDeniedException.class, () -> service.getAnalysis("A", null));
        assertThrows(AccessDeniedException.class, () -> service.confirmRooms("A", new FloorPlanConfirmRequest()));
        verifyNoInteractions(revisions, rooms, assets);
    }

    @Test void previewAndRealPhaseRemainReadableWhenRecognitionFails() {
        var running = service.getAnalysis("A", null);
        assertEquals("analyzing", running.getStatus());
        assertEquals("http://test/preview.png", running.getPreviewUrl());
        assertEquals("RECOGNIZING", running.getProcessing().path("stage").asText());
        service.failBackground("A", "模型超时", json.createObjectNode().put("stage", "FAILED"));
        var failed = service.getAnalysis("A", null);
        assertEquals("failed", failed.getStatus());
        assertEquals("http://test/preview.png", failed.getPreviewUrl());
        assertEquals("FAILED", failed.getProcessing().path("stage").asText());
        assertEquals("FAILED", revision.getRevisionStatus());
        assertThrows(BusinessException.class, () -> service.completeBackground("A", json.createObjectNode(), "http://test"));
        verify(rooms, never()).insert(any(FloorPlanRoom.class));
    }

    @Test void finalSaveReusesEarlyPreviewAndRejectsDuplicateCompletion() throws Exception {
        var result = (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree("{\"rooms\":[],\"units\":\"px\",\"drawingBounds\":{\"minX\":0,\"minY\":0,\"maxX\":100,\"maxY\":80}}");
        service.completeBackground("A", result, "http://test");
        assertEquals("awaiting_confirm", analysis.getStatus());
        assertEquals("READY", revision.getRevisionStatus());
        assertEquals("PREVIEW", revision.getPreviewImageId());
        assertTrue(result.path("functionalZoneTimingMs").isNumber());
        assertEquals("1.0.0", result.path("functionalZonePromptVersion").asText());
        verifyNoInteractions(assets);
        verify(rooms, never()).insert(any(FloorPlanRoom.class));
        assertThrows(BusinessException.class, () -> service.completeBackground("A", result, "http://test"));
    }

    @Test void deletedFloorStopsQueuedRecognitionWrites() {
        when(floors.lockForUse("OFLR-1")).thenReturn(null);
        var result = json.createObjectNode();
        assertThrows(BusinessException.class, () -> service.publishPreview("A", result, "http://test"));
        assertThrows(BusinessException.class, () -> service.completeBackground("A", result, "http://test"));
        service.updateProgress("A", result);
        service.failBackground("A", "识别未完成", result);

        verify(analyses, never()).updateById(any(FloorPlanAnalysis.class));
        verifyNoInteractions(rooms, revisions, assets);
    }

    @Test void directQwenResultKeepsItsModelForFunctionalClassification() throws Exception {
        var result = json.createObjectNode().put("recognitionGateway", "dashscope")
            .put("model", "qwen4-max").put("units", "px");
        result.putArray("rooms").addObject().put("label", "会议室").put("roomType", "MEETING_ROOM");
        var briefs = List.of(new SpaceFunctionalZoneClassifier.RoomBrief("会议室", "MEETING_ROOM"));
        when(functionalZones.classify(briefs, "qwen4-max")).thenReturn(List.of(SpaceFunctionalZones.MEETING));

        service.completeBackground("A", result, "http://test");

        verify(functionalZones).classify(briefs, "qwen4-max");
        assertEquals(SpaceFunctionalZones.MEETING,
            json.readTree(analysis.getRawResult()).path("rooms").get(0).path("functionalZone").asText());
    }

    @Test void progressCannotOverwriteConfirmationFieldsOrChangeTerminalAnalyses() {
        service.updateProgress("A", json.createObjectNode().put("stage", "REFINING"));
        verify(analyses).updateById(argThat((FloorPlanAnalysis value) -> value.getStatus() == null && value.getPreviewImageId() == null && value.getRawResult().contains("REFINING")));
        clearInvocations(analyses);
        analysis.setStatus("confirmed");
        service.updateProgress("A", json.createObjectNode().put("stage", "DONE"));
        verify(analyses, never()).updateById(any(FloorPlanAnalysis.class));
    }
}
