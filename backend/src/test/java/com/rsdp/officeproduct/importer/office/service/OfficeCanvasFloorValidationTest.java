package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.dto.SaveCustomerCommentRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OfficeCanvasFloorValidationTest {
    private final OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
    private final OfficeProjectService projects = mock(OfficeProjectService.class);
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final OfficeCanvasMapper canvases = mock(OfficeCanvasMapper.class);
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeService service = new OfficeService(locks, projects, access, canvases, mock(OfficeCartMapper.class),
        mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class), mock(OfficeCatalogLinks.class), json, mock(LocalOfficeProductCatalog.class));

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

    @Test void customerCommentAppendsRevisionWithOnlyTheTargetSpaceChanged() throws Exception {
        OfficeCanvas current = savedCanvas();
        var comment = json.readTree("""
            {"version":1,"blocks":[{"type":"text","text":"靠墙摆放"},
             {"type":"product","mentionId":"M1","productId":"P1","productName":"职员台"}]}
            """);
        when(canvases.selectList(any())).thenReturn(List.of(current));

        var result = service.saveCustomerComment("FLOOR", "ZONE", new SaveCustomerCommentRequest(8, "TOKEN", comment));

        var row = ArgumentCaptor.forClass(OfficeCanvas.class);
        var order = inOrder(access, locks, projects, canvases);
        order.verify(projects).requireFloor("FLOOR");
        order.verify(access).requireFloorPermission("FLOOR", OfficeProjectPermission.EDIT);
        order.verify(locks).lockWorkspace("FLOOR");
        order.verify(projects).requireFloorForWrite("FLOOR");
        order.verify(canvases).selectList(any());
        order.verify(canvases).insert(row.capture());
        order.verify(canvases).retireProposalConfirmations("FLOOR");
        var expected = json.readTree(current.getObjectsJson());
        assertFalse(expected.get(0).has("customerComment"));
        ((ObjectNode) expected.get(0)).set("customerComment", comment);
        assertEquals(expected, json.readTree(row.getValue().getObjectsJson()));
        assertEquals(current.getFilesJson(), row.getValue().getFilesJson());
        assertEquals("TOKEN", result.getSchemeToken());
        assertEquals(9, result.getRevision());
        assertEquals(comment, json.valueToTree(result.getObjects()).get(0).path("customerComment"));

        when(canvases.selectList(any())).thenReturn(List.of(row.getValue()));
        assertEquals(9, service.saveCustomerComment("FLOOR", "ZONE", new SaveCustomerCommentRequest(9, "TOKEN", comment)).getRevision());
        verify(canvases, times(1)).insert(any(OfficeCanvas.class));
        verify(canvases, times(1)).retireProposalConfirmations("FLOOR");

        var cleared = service.saveCustomerComment("FLOOR", "ZONE", new SaveCustomerCommentRequest(9, "TOKEN", json.nullNode()));
        assertEquals(10, cleared.getRevision());
        assertFalse(json.valueToTree(cleared.getObjects()).get(0).has("customerComment"));
        verify(canvases, times(2)).insert(any(OfficeCanvas.class));
    }

    @Test void customerCommentRejectsStaleCanvasOrSchemeAndReadOnlyUser() throws Exception {
        when(canvases.selectList(any())).thenReturn(List.of(savedCanvas()));
        var comment = json.readTree("{\"version\":1,\"blocks\":[{\"type\":\"text\",\"text\":\"新批注\"}]}");
        for (var stale : List.of(new SaveCustomerCommentRequest(7, "TOKEN", comment),
            new SaveCustomerCommentRequest(8, "OLD-TOKEN", comment))) {
            assertEquals(409, assertThrows(BusinessException.class,
                () -> service.saveCustomerComment("FLOOR", "ZONE", stale)).getCode());
        }
        doThrow(new AccessDeniedException("无权编辑")).when(access).requireFloorPermission("FLOOR", OfficeProjectPermission.EDIT);
        assertThrows(AccessDeniedException.class,
            () -> service.saveCustomerComment("FLOOR", "ZONE", new SaveCustomerCommentRequest(8, "TOKEN", comment)));
        verify(locks, times(2)).lockWorkspace("FLOOR");
        verify(canvases, never()).insert(any(OfficeCanvas.class));
        verify(canvases, never()).retireProposalConfirmations("FLOOR");
    }

    private OfficeCanvas savedCanvas() {
        var canvas = new OfficeCanvas();
        canvas.setProjectId("FLOOR");
        canvas.setRevision(8);
        canvas.setSchemeToken("TOKEN");
        canvas.setMode("overview");
        canvas.setFilesJson("[]");
        canvas.setObjectsJson("""
            [{"id":"ZONE","kind":"zone","note":"原需求备注","reviewConfirmation":{"status":"CONFIRMED"}},
             {"id":"NEIGHBOR","kind":"zone","customerComment":{"version":1,"blocks":[{"type":"text","text":"邻室批注"}]}},
             {"id":"FURNITURE","kind":"furniture","zoneId":"ZONE","x":1800,"layoutConfirmed":true}]
            """);
        return canvas;
    }
}
