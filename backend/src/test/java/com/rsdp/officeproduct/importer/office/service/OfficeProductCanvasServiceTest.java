package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductCanvasDtos;
import com.rsdp.officeproduct.importer.office.dto.OfficeSchemeDtos;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OfficeProductCanvasServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeService office = mock(OfficeService.class);
    private final OfficeProjectService projects = mock(OfficeProjectService.class);
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final OfficeRoomSchemeService roomSchemes = mock(OfficeRoomSchemeService.class);
    private final OfficeDesignFloorMapper floorMapper = mock(OfficeDesignFloorMapper.class);
    private final OfficeDesignProjectMapper projectMapper = mock(OfficeDesignProjectMapper.class);
    private OfficeProductCanvasService service;
    private CanvasDto canvas;

    @BeforeEach void setup() throws Exception {
        service = new OfficeProductCanvasService(office, projects, access, roomSchemes, floorMapper, projectMapper, json);
        canvas = new CanvasDto();
        canvas.setProjectId("FLOOR-1");
        canvas.setRevision(5);
        canvas.setSchemeToken("TOKEN-1");
        canvas.setObjects(json.readValue("""
            [{"id":"Z1","kind":"zone","name":"会议室","reviewUnit":"mm",
              "polygon":[[0,0],[6000,0],[6000,4000],[0,4000]],
              "reviewConfirmation":{"status":"CONFIRMED"}},
             {"id":"F1","kind":"furniture","zoneId":"Z1","label":"会议桌","x":100,"y":200,"w":1800,"h":900,
              "rotation":90,"layoutConfirmed":true,"productId":"SKU-1",
              "productSelection":{"product":{"id":"SKU-1","name":"胡桃木会议桌","variant":"1800×900","price":2600,"imageUrl":"/uploads/t.png"}}}]
            """, new TypeReference<List<Object>>() {}));
        when(office.getCanvas("FLOOR-1")).thenReturn(canvas);
        when(access.canFloor("FLOOR-1", OfficeProjectPermission.EDIT)).thenReturn(true);
        when(roomSchemes.state("FLOOR-1", "Z1")).thenReturn(new OfficeSchemeDtos.State("B", true, "B", List.of("A", "B")));
        OfficeDesignFloor floor = new OfficeDesignFloor();
        floor.setFloorId("FLOOR-1");
        floor.setProjectId("PROJECT-1");
        floor.setName("一层");
        when(floorMapper.selectById("FLOOR-1")).thenReturn(floor);
        OfficeDesignProject project = new OfficeDesignProject();
        project.setProjectId("PROJECT-1");
        project.setName("办公总部项目");
        when(projectMapper.selectById("PROJECT-1")).thenReturn(project);
    }

    @Test void returnsProjectFloorRoomSchemeAndProductContent() {
        var line = new CartItemDto();
        line.setZoneId("Z1");
        var priced = new OfficeProductDto();
        priced.setId("SKU-1");
        priced.setPrice(new BigDecimal("2888"));
        when(office.listCart("FLOOR-1")).thenReturn(List.of(line));
        when(office.proposalCsvProducts("FLOOR-1", List.of(line), canvas)).thenReturn(List.of(priced));
        OfficeProductCanvasDtos.Context context = service.context("FLOOR-1", "Z1", 5);
        assertEquals("PROJECT-1", context.projectId());
        assertEquals("办公总部项目", context.projectName());
        assertEquals("FLOOR-1", context.floorId());
        assertEquals("一层", context.floorName());
        assertEquals("Z1", context.zoneId());
        assertEquals("会议室", context.zoneName());
        assertEquals(5, context.revision());
        assertEquals("TOKEN-1", context.schemeToken());
        assertEquals("B", context.scheme().activeSlot());
        assertEquals("B", context.scheme().confirmedSlot());
        assertTrue(context.scheme().confirmed());
        assertEquals(List.of("A", "B"), context.scheme().slots());
        assertTrue(context.reviewConfirmed());
        assertTrue(context.layoutConfirmed());
        assertNull(context.blocker());
        assertFalse(context.readOnly());
        assertTrue(context.canFormalSelect());
        assertEquals(1, context.furniture().size());
        var item = context.furniture().getFirst();
        assertEquals("会议桌", item.label());
        assertEquals("胡桃木会议桌", item.productName());
        assertEquals("1800×900", item.variantName());
        assertEquals(new BigDecimal("2888"), item.price());
        assertEquals("/uploads/t.png", item.imageUrl());
        assertEquals(100.0, item.x());
        assertEquals(90.0, item.rotation());
        verify(projects).requireFloor("FLOOR-1");
        verify(access).requireFloorPermission("FLOOR-1", OfficeProjectPermission.READ);
    }

    @Test void reportsUnsavedWhenClientIsAheadOfAuthoritativeCanvas() {
        OfficeProductCanvasDtos.Context context = service.context("FLOOR-1", "Z1", 6);
        assertNotNull(context.blocker());
        assertEquals("UNSAVED", context.blocker().code());
        assertEquals("画布尚未保存，请先保存当前编辑后再进入产品画布", context.blocker().message());
        assertFalse(context.canFormalSelect());
    }

    @Test void readsNewerRemoteCanvasWithoutTrustingSnapshotPrices() {
        var context = service.context("FLOOR-1", "Z1", 4);
        assertEquals(5, context.revision());
        assertNull(context.blocker());
        assertNull(context.furniture().getFirst().price());
    }

    @Test void reportsReviewPendingWhenZoneConfirmationMissing() throws Exception {
        canvas.getObjects().set(0, json.readValue("""
            {"id":"Z1","kind":"zone","name":"会议室","reviewUnit":"mm",
             "polygon":[[0,0],[6000,0],[6000,4000],[0,4000]],
             "reviewConfirmation":{"status":"STALE"}}
            """, Object.class));
        OfficeProductCanvasDtos.Context context = service.context("FLOOR-1", "Z1", 5);
        assertEquals("REVIEW_PENDING", context.blocker().code());
        assertEquals("当前空间待复核确认，请先完成空间复核", context.blocker().message());
        assertFalse(context.reviewConfirmed());
        assertFalse(context.canFormalSelect());
    }

    @Test void reportsLayoutPendingWhenFurnitureIsUnconfirmedOrMissing() throws Exception {
        canvas.getObjects().set(1, json.readValue("""
            {"id":"F1","kind":"furniture","zoneId":"Z1","label":"会议桌","x":100,"y":200,"w":1800,"h":900,
             "rotation":0,"layoutConfirmed":false}
            """, Object.class));
        OfficeProductCanvasDtos.Context unconfirmed = service.context("FLOOR-1", "Z1", 5);
        assertEquals("LAYOUT_PENDING", unconfirmed.blocker().code());
        assertEquals("当前空间待确认排版，请先完成排版并确认家具", unconfirmed.blocker().message());
        assertFalse(unconfirmed.layoutConfirmed());

        canvas.setObjects(List.of(canvas.getObjects().getFirst()));
        OfficeProductCanvasDtos.Context empty = service.context("FLOOR-1", "Z1", 5);
        assertEquals("LAYOUT_PENDING", empty.blocker().code());
        assertFalse(empty.canFormalSelect());
    }

    @Test void readOnlyKeepsViewingAvailableButDisablesFormalSelection() {
        when(access.canFloor("FLOOR-1", OfficeProjectPermission.EDIT)).thenReturn(false);
        OfficeProductCanvasDtos.Context context = service.context("FLOOR-1", "Z1", 5);
        assertTrue(context.readOnly());
        assertNull(context.blocker());
        assertFalse(context.canFormalSelect());
        assertEquals(1, context.furniture().size());
    }

    @Test void rejectsUnknownZone() {
        var error = assertThrows(BusinessException.class, () -> service.context("FLOOR-1", "MISSING", 5));
        assertEquals("当前楼层不存在该空间", error.getMessage());
    }
}
