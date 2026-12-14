package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class OfficeCanvasFloorValidationTest {
    private final OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
    private final OfficeProjectService projects = mock(OfficeProjectService.class);
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final OfficeCanvasMapper canvases = mock(OfficeCanvasMapper.class);
    private final OfficeCartMapper cart = mock(OfficeCartMapper.class);
    private final OfficeService service = new OfficeService(locks, projects, access, canvases, cart,
        mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class), mock(OfficeCatalogLinks.class), new ObjectMapper(), mock(LocalOfficeProductCatalog.class));

    @Test void explicitLegacyFloorRemainsUsable() {
        var request = new SaveCanvasRequest();
        request.setProjectId("OFFICE-PROJECT-001");
        request.setMode("overview");
        request.setObjects(List.of());
        request.setFiles(List.of());
        service.saveCanvas(request);
        var order = inOrder(projects, locks, canvases);
        order.verify(projects).requireFloor("OFFICE-PROJECT-001");
        order.verify(locks).lockWorkspace("OFFICE-PROJECT-001");
        order.verify(projects).requireFloorForWrite("OFFICE-PROJECT-001");
        order.verify(canvases).insert(any(com.rsdp.officeproduct.importer.office.entity.OfficeCanvas.class));
    }

    @Test void blankScopeIsRejectedWithoutSavingToLegacyFloor() {
        var request = new SaveCanvasRequest();
        request.setMode("overview");
        request.setObjects(List.of());
        doThrow(new BusinessException("楼层不存在，请先创建项目和楼层")).when(projects).requireFloor(null);
        assertThrows(BusinessException.class, () -> service.saveCanvas(request));
        verifyNoInteractions(locks, canvases);
    }

    @Test void unknownScopeIsRejectedBeforeCanvasWrite() {
        var request = new SaveCanvasRequest();
        request.setProjectId("UNKNOWN-WORKSPACE");
        request.setMode("overview");
        doThrow(new BusinessException("楼层不存在，请先创建项目和楼层")).when(projects).requireFloor("UNKNOWN-WORKSPACE");
        assertThrows(BusinessException.class, () -> service.saveCanvas(request));
        verifyNoInteractions(locks);
        verify(canvases, never()).insert(any(com.rsdp.officeproduct.importer.office.entity.OfficeCanvas.class));
    }

    @Test void traceReplacementSavesDrawingAndClearsOnlyThatFloorUnderTheSameLock() {
        var request = traceDraft("/uploads/floor-plan/TEST-1.png");
        request.setClearCart(true);
        var existing = existingCanvas(7);
        when(canvases.selectList(any())).thenReturn(List.of(existing));

        var saved = service.saveCanvas(request);

        assertEquals("FLOOR-TRACE", saved.getProjectId());
        assertEquals(8, saved.getRevision());
        assertNotEquals(existing.getSchemeToken(), saved.getSchemeToken());
        assertEquals(request.getFiles(), saved.getFiles());
        var order = inOrder(access, locks, canvases, cart);
        order.verify(access).requireFloorPermission("FLOOR-TRACE", OfficeProjectPermission.EDIT);
        order.verify(locks).lockWorkspace("FLOOR-TRACE");
        order.verify(canvases).insert(any(OfficeCanvas.class));
        order.verify(cart).delete(argThat(query -> query instanceof QueryWrapper<?> scoped
            && scoped.getCustomSqlSegment().contains("project_id")
            && scoped.getParamNameValuePairs().containsValue("FLOOR-TRACE")));
        order.verify(canvases).retireProposalConfirmations("FLOOR-TRACE");
    }

    @Test void staleTraceTransitionCannotSaveOrClearNewerCanvas() {
        when(canvases.selectList(any())).thenReturn(List.of(existingCanvas(8)));
        var request = traceDraft("/uploads/floor-plan/TEST-1.png");
        request.setRevision(9);
        assertThrows(BusinessException.class, () -> service.saveCanvas(request));
        request.setClearCart(true);
        assertThrows(BusinessException.class, () -> service.saveCanvas(request));

        verify(canvases, never()).insert(any(OfficeCanvas.class));
        verifyNoInteractions(cart);
    }

    @Test void keepingSpacesInTraceRejectsAnOrdinarySaveFromTheOldDrawingAtEqualRevision() {
        var existing = existingCanvas(7);
        when(canvases.selectList(any())).thenReturn(List.of(existing));
        var request = traceDraft("/uploads/floor-plan/TEST-1.png");

        var saved = service.saveCanvas(request);

        assertNotEquals(existing.getSchemeToken(), saved.getSchemeToken());
        assertEquals(request.getFiles(), saved.getFiles());
        var written = ArgumentCaptor.forClass(OfficeCanvas.class);
        verify(canvases).insert(written.capture());
        when(canvases.selectList(any())).thenReturn(List.of(written.getValue()));
        var stale = new SaveCanvasRequest();
        stale.setProjectId(saved.getProjectId());
        stale.setMode("overview");
        stale.setObjects(List.of());
        stale.setFiles(List.of(Map.of("drawingId", "DRAWING")));
        stale.setRevision(saved.getRevision());
        stale.setSchemeToken(existing.getSchemeToken());

        assertThrows(BusinessException.class, () -> service.saveCanvas(stale));
        verify(canvases, times(1)).insert(any(OfficeCanvas.class));
        verifyNoInteractions(cart);
    }

    @Test void traceTransitionRejectsAnUnsafePreviewBeforeWriting() {
        assertThrows(BusinessException.class, () -> service.saveCanvas(traceDraft("data:image/svg+xml;base64,AAAA")));
        assertThrows(BusinessException.class, () -> service.saveCanvas(traceDraft("/uploads/images/OTHER.png")));
        assertThrows(BusinessException.class, () -> service.saveCanvas(traceDraft("data:image/png;base64," + "A".repeat(600_000))));
        verifyNoInteractions(locks, canvases, cart);
    }

    private SaveCanvasRequest traceDraft(String url) {
        var request = new SaveCanvasRequest();
        request.setProjectId("FLOOR-TRACE");
        request.setMode("overview");
        request.setObjects(List.of());
        request.setRevision(8);
        request.setExpectedCanvasRevision(7);
        request.setSchemeToken("SCHEME");
        request.setFiles(List.of(Map.of("drawingId", "DRAWING", "trace", Map.of(
            "version", 1, "id", "TRACE-DRAFT", "previewUrl", url, "sourceYAxis", "up", "mmPerSourceUnit", 2,
            "previewBounds", Map.of("minX", 100, "minY", 200, "maxX", 900, "maxY", 600)))));
        return request;
    }

    private OfficeCanvas existingCanvas(int revision) {
        var canvas = new OfficeCanvas();
        canvas.setProjectId("FLOOR-TRACE");
        canvas.setSchemeToken("SCHEME");
        canvas.setRevision(revision);
        canvas.setObjectsJson("[]");
        canvas.setFilesJson("[]");
        return canvas;
    }
}
