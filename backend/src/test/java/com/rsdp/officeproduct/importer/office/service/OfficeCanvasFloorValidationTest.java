package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.*;

class OfficeCanvasFloorValidationTest {
    private final OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
    private final OfficeProjectService projects = mock(OfficeProjectService.class);
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final OfficeCanvasMapper canvases = mock(OfficeCanvasMapper.class);
    private final OfficeService service = new OfficeService(locks, projects, access, canvases, mock(OfficeCartMapper.class),
        mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class), mock(OfficeCatalogLinks.class), new ObjectMapper(), mock(LocalOfficeProductCatalog.class));

    @Test void salesCannotReadDealerSelectionPricesAndDoNotChangeTheSavedCanvas() {
        var saved = new OfficeCanvas();
        saved.setObjectsJson("""
            [{"kind":"furniture","productSelection":{"product":{"price":789,"name":"desk"}}}]
            """);
        saved.setFilesJson("[]");
        when(canvases.selectList(any())).thenReturn(List.of(saved));
        var user = new OfficeUser();
        user.setRole("USER");
        user.setSource("FACTORY_SALES");
        when(access.currentUserOrNull()).thenReturn(user);
        String external = service.getCanvas("F").getObjects().toString();
        assertTrue(external.contains("desk"));
        assertFalse(external.contains("789"));
        user.setSource("DEALER_STAFF");
        assertTrue(service.getCanvas("F").getObjects().toString().contains("789"));
    }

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
}
