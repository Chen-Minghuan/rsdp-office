package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.entity.FloorPlanAnalysis;
import com.rsdp.officeproduct.importer.entity.FloorPlanRoom;
import com.rsdp.officeproduct.importer.entity.FloorPlanSceneRevision;
import com.rsdp.officeproduct.importer.mapper.*;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class FloorPlanCadBackgroundPersistenceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final FloorPlanAnalysisMapper analyses = mock(FloorPlanAnalysisMapper.class);
    private final FloorPlanRoomMapper rooms = mock(FloorPlanRoomMapper.class);
    private final FloorPlanSceneRevisionMapper revisions = mock(FloorPlanSceneRevisionMapper.class);
    private final ImageAssetsMapper assets = mock(ImageAssetsMapper.class);
    private final OfficeDesignFloorMapper floors = mock(OfficeDesignFloorMapper.class);
    private final OfficeProjectAccessService projectAccess = mock(OfficeProjectAccessService.class);
    private final FloorPlanService service = new FloorPlanService(analyses,
        floors, projectAccess, rooms, revisions, assets,
        mock(CadParseClient.class), mock(VisionRecognitionClient.class), mock(FloorPlanDimensionService.class),
        mock(FloorPlanDesignCorrectionService.class), json, new SpatialGeometryService(), mock(SpaceFunctionalZoneClassifier.class));

    private final String originalUserDir = System.getProperty("user.dir");

    @TempDir Path directory;

    @AfterEach void restoreUserDir() {
        System.setProperty("user.dir", originalUserDir);
    }

    @Test void cadBackgroundWorkSavesDurableSourceAndCompletesAsCadGeometry() throws Exception {
        System.setProperty("user.dir", directory.toString());
        when(floors.lockForUse("FLOOR-1")).thenReturn("FLOOR-1");
        final FloorPlanAnalysis[] storedAnalysis = new FloorPlanAnalysis[1];
        final FloorPlanSceneRevision[] storedRevision = new FloorPlanSceneRevision[1];
        doAnswer(call -> {
            storedAnalysis[0] = call.getArgument(0);
            when(analyses.selectById(storedAnalysis[0].getAnalysisId())).thenAnswer(inv -> storedAnalysis[0]);
            return 1;
        }).when(analyses).insert(any(FloorPlanAnalysis.class));
        doAnswer(call -> {
            storedRevision[0] = call.getArgument(0);
            when(revisions.selectByRevision(anyString(), eq(1))).thenAnswer(inv -> storedRevision[0]);
            return 1;
        }).when(revisions).insert(any(FloorPlanSceneRevision.class));

        var cad = new MockMultipartFile("cad", "二层平面.dxf", "application/dxf", "dxf-content".getBytes());
        var work = service.beginCadBackground(cad, "FLOOR-1", "二层平面.dxf", "http://test");

        assertEquals("cad", storedAnalysis[0].getInputMode());
        assertEquals("analyzing", storedAnalysis[0].getStatus());
        assertEquals("QUEUED", json.readTree(storedAnalysis[0].getRawResult()).path("processing").path("stage").asText());
        assertTrue(Files.exists(work.sourceFile()), "请求返回前 CAD 源文件必须已持久化，后台线程不能依赖临时上传文件");
        assertEquals("dxf-content", Files.readString(work.sourceFile()));
        assertEquals("二层平面.dxf", work.filename());

        service.completeCadBackground(work.analysisId(),
            (com.fasterxml.jackson.databind.node.ObjectNode) json.readTree("{\"rooms\":[],\"drawingBounds\":{\"minX\":0,\"minY\":0,\"maxX\":100,\"maxY\":80}}"),
            "http://test");

        assertEquals("awaiting_confirm", storedAnalysis[0].getStatus());
        assertEquals("cad_geometry", storedAnalysis[0].getGeometrySource(), "CAD 后台完成不能写成 AI 视觉来源");
        assertEquals("READY", storedRevision[0].getRevisionStatus());
        verify(rooms, never()).insert(any(FloorPlanRoom.class));
    }
}
