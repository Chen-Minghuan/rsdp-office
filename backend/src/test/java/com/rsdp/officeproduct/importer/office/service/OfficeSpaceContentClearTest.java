package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.SpaceContentClearRequest;
import com.rsdp.officeproduct.importer.office.dto.SpaceContentClearResult;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class OfficeSpaceContentClearTest {
    private final ObjectMapper json = new ObjectMapper();
    private OfficeCanvasMapper canvasMapper;
    private OfficeCartMapper cartMapper;
    private OfficeCanvas latest;
    private OfficeService service;

    @BeforeEach void setup() {
        canvasMapper = mock(OfficeCanvasMapper.class);
        cartMapper = mock(OfficeCartMapper.class);
        latest = new OfficeCanvas();
        latest.setProjectId("FLOOR-1");
        latest.setRevision(7);
        latest.setSchemeToken("token-1");
        latest.setMode("overview");
        latest.setObjectsJson("""
            [{"id":"A","kind":"zone","name":"A","polygon":[[0,0],[1000,0],[1000,1000],[0,1000]],
              "obstacles":[{"kind":"DOOR_CLEARANCE"}],"layoutRegions":[{"id":"r"}],"facilities":[{"id":"f"}],
              "layoutPreferences":{"channels":[{"id":"c"}],"exclusions":[{"id":"e"}]},"confirmed":true,"confirmedAt":1,
              "reviewConfirmation":{"status":"STALE"}},
             {"id":"B","kind":"zone","name":"B","obstacles":[{"kind":"WINDOW"}]},
             {"id":"FA","kind":"furniture","zoneId":"A"},
             {"id":"NOTE","kind":"note","zoneId":"A"},
             {"id":"FB","kind":"furniture","zoneId":"B"}]
            """);
        latest.setFilesJson("[]");
        latest.setBlank(false);
        latest.setCreatedAt(LocalDateTime.now());
        when(canvasMapper.selectList(any())).thenReturn(List.of(latest));
        OfficeCart first = new OfficeCart(); first.setLineId("CART-1"); first.setProjectId("FLOOR-1"); first.setZoneId("A");
        OfficeCart second = new OfficeCart(); second.setLineId("CART-2"); second.setProjectId("FLOOR-1"); second.setZoneId("A");
        when(cartMapper.selectList(any())).thenReturn(List.of(first, second));
        OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
        service = new OfficeService(locks, mock(OfficeProjectService.class), mock(OfficeProjectAccessService.class),
            canvasMapper, cartMapper, mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class),
            mock(OfficeCatalogLinks.class), json, mock(LocalOfficeProductCatalog.class));
    }

    private SpaceContentClearRequest request(int revision, String token) {
        SpaceContentClearRequest request = new SpaceContentClearRequest();
        request.setBaseCanvasRevision(revision);
        request.setSchemeToken(token);
        return request;
    }

    @Test void clearsOnlyTargetSpaceAndCommitsOneRevision() {
        SpaceContentClearResult result = service.clearSpaceContent("FLOOR-1", "A", request(7, "token-1"));

        assertEquals("A", result.getSpaceId());
        assertEquals(8, result.getCanvasRevision());
        assertEquals(List.of("CART-1", "CART-2"), result.getRemovedCartLineIds());
        assertEquals(8, result.getCanvas().getRevision());
        var objects = json.valueToTree(result.getCanvas().getObjects());
        assertFalse(objects.toString().contains("\"id\":\"FA\""));
        assertFalse(objects.toString().contains("\"id\":\"NOTE\""));
        assertTrue(objects.toString().contains("\"id\":\"FB\""));
        var zoneA = objects.get(0);
        assertEquals(0, zoneA.path("obstacles").size());
        assertEquals(0, zoneA.path("layoutRegions").size());
        assertEquals(0, zoneA.path("facilities").size());
        assertEquals(0, zoneA.path("layoutPreferences").path("channels").size());
        assertEquals(0, zoneA.path("layoutPreferences").path("exclusions").size());
        assertEquals(false, zoneA.path("confirmed").asBoolean());
        assertFalse(zoneA.has("confirmedAt"));
        assertEquals("STALE", zoneA.path("reviewConfirmation").path("status").asText(), "清空设施不替用户确认复核");
        assertEquals(1, objects.get(1).path("obstacles").size(), "其他空间保持不变");
        verify(canvasMapper).insert(any(OfficeCanvas.class));
        verify(cartMapper).delete(any());
        verify(canvasMapper).retireProposalConfirmations("FLOOR-1");
    }

    @Test void staleRevisionDoesNotWriteOrDelete() {
        assertThrows(BusinessException.class, () -> service.clearSpaceContent("FLOOR-1", "A", request(6, "token-1")));
        verify(canvasMapper, never()).insert(any(OfficeCanvas.class));
        verify(cartMapper, never()).delete(any());
    }

    @Test void staleSchemeTokenDoesNotWriteOrDelete() {
        assertThrows(BusinessException.class, () -> service.clearSpaceContent("FLOOR-1", "A", request(7, "old-token")));
        verify(canvasMapper, never()).insert(any(OfficeCanvas.class));
        verify(cartMapper, never()).delete(any());
    }

    @Test void unknownSpaceDoesNotWriteOrDelete() {
        assertThrows(BusinessException.class, () -> service.clearSpaceContent("FLOOR-1", "MISSING", request(7, "token-1")));
        verify(canvasMapper, never()).insert(any(OfficeCanvas.class));
        verify(cartMapper, never()).delete(any());
    }

    @Test void policyIsPureAndReportsMissingSpace() throws Exception {
        ArrayNode objects = (ArrayNode) json.readTree("[{\"id\":\"A\",\"kind\":\"zone\"},{\"id\":\"x\",\"kind\":\"furniture\",\"zoneId\":\"A\"}]");
        assertTrue(OfficeSpaceContentClearPolicy.clear(objects, "A"));
        assertEquals(1, objects.size());
        assertFalse(OfficeSpaceContentClearPolicy.clear(objects, "missing"));
        assertEquals(1, objects.size());
    }
}
