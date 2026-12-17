package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeSchemeDtos;
import com.rsdp.officeproduct.importer.office.mapper.*;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OfficeRoomChoiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeService office = mock(OfficeService.class);
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
    private final OfficeRoomSchemeMapper schemes = mock(OfficeRoomSchemeMapper.class);
    private final OfficeCanvasMapper canvasRecords = mock(OfficeCanvasMapper.class);
    private final OfficeProposalConfirmationMapper confirmations = mock(OfficeProposalConfirmationMapper.class);

    private void savedCanvas() throws Exception {
        savedCanvas(false);
    }

    private void savedCanvas(boolean locked) throws Exception {
        var canvas = new CanvasDto();
        canvas.setProjectId("FLOOR");
        canvas.setRevision(4);
        canvas.setSchemeToken("TOKEN-B");
        canvas.setObjects(json.readValue("""
            [{"id":"Z1","kind":"zone","name":"保留房间","reviewUnit":"mm",
              "polygon":[[0,0],[6000,0],[6000,4000],[0,4000]],"locked":%s,"reviewConfirmation":{"status":"CONFIRMED"}},
             {"id":"F1","kind":"furniture","zoneId":"Z1","x":1000,"y":1000,"w":1200,"h":600,
              "rotation":0,"layoutConfirmed":true,"productId":"SKU",
              "productSelection":{"product":{"id":"SKU","rspuId":"RSPU","price":100}}}]
            """.formatted(locked), new TypeReference<List<Object>>() {}));
        var line = new CartItemDto();
        line.setLineId("LINE");
        line.setZoneId("Z1");
        line.setProductId("SKU");
        line.setQty(1);
        when(office.getCanvas("FLOOR")).thenReturn(canvas);
        when(office.listCart("FLOOR")).thenReturn(List.of(line));
    }

    private OfficeProposalConfirmationService proposalService() {
        return new OfficeProposalConfirmationService(office, access, locks, confirmations, schemes, json);
    }

    private OfficeRoomSchemeService roomService() {
        return new OfficeRoomSchemeService(office, locks, schemes, mock(OfficeCartMapper.class), json, canvasRecords);
    }

    @Test void deletedRoomsDoNotBlockButExistingUnconfirmedRoomDoes() throws Exception {
        savedCanvas();
        var service = proposalService();
        when(schemes.findUnconfirmedZoneIds("FLOOR")).thenReturn(List.of("DELETED-ZONE"));
        assertNotNull(service.confirm("FLOOR", new OfficeProposalConfirmationService.Request(4, "TOKEN-B")));
        when(schemes.findUnconfirmedZoneIds("FLOOR")).thenReturn(List.of("Z1"));
        var error = assertThrows(BusinessException.class,
            () -> service.confirm("FLOOR", new OfficeProposalConfirmationService.Request(4, "TOKEN-B")));
        assertTrue(error.getMessage().contains("保留房间"));
    }

    @Test void staleChoiceRejectedAndMatchingChoiceLocksExpectedSlot() throws Exception {
        savedCanvas();
        when(schemes.find("FLOOR", "Z1")).thenReturn(new OfficeRoomSchemeMapper.Row("B", "{}", null));
        var service = roomService();
        assertThrows(BusinessException.class,
            () -> service.confirmChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 3, "TOKEN-A", "A")));
        assertThrows(BusinessException.class,
            () -> service.confirmChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-A", "B")));
        assertThrows(BusinessException.class,
            () -> service.confirmChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "A")));
        verify(schemes, never()).setConfirmedSlot(anyString(), anyString(), any());
        var result = service.confirmChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "B"));
        assertEquals("B", result.confirmedSlot());
        verify(canvasRecords).retireProposalConfirmations("FLOOR");
    }

    @Test void cancelChoiceInvalidatesFloorConfirmation() throws Exception {
        savedCanvas();
        when(schemes.find("FLOOR", "Z1")).thenReturn(new OfficeRoomSchemeMapper.Row("B", "{}", "B"));
        assertNull(roomService().cancelChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "B")).confirmedSlot());
        verify(canvasRecords).retireProposalConfirmations("FLOOR");
    }

    @Test void lockedRoomRejectsUnconfirmedPlanSwitchBeforeCartOrCanvasWrites() throws Exception {
        savedCanvas(true);
        when(schemes.find("FLOOR", "Z1")).thenReturn(new OfficeRoomSchemeMapper.Row("A",
            "{\"B\":{\"geometry\":{},\"furniture\":[],\"cart\":[]}}", null));
        var cart = mock(OfficeCartMapper.class);
        var service = new OfficeRoomSchemeService(office, locks, schemes, cart, json, canvasRecords);

        var error = assertThrows(BusinessException.class,
            () -> service.activate("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "B")));
        assertEquals(409, error.getCode());
        assertTrue(error.getMessage().contains("已锁定"));
        var order = inOrder(locks, office);
        order.verify(locks).lockWorkspace("FLOOR");
        order.verify(office).getCanvas("FLOOR");
        verifyNoInteractions(cart);
        verify(office, never()).replaceSchemeCanvas(any());
        verify(schemes, never()).save(anyString(), anyString(), anyString(), anyString());
    }

    @Test void createPlanCOnlyAfterPlanBAndCapAtThree() throws Exception {
        savedCanvas();
        var service = roomService();
        // 只有 Plan A 时不能跳过 Plan B 直接创建 Plan C
        var skip = assertThrows(BusinessException.class,
            () -> service.activate("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "C")));
        assertTrue(skip.getMessage().contains("Plan B"));
        verify(schemes, never()).save(anyString(), anyString(), anyString(), anyString());

        // 已有 Plan A/B 时创建 Plan C：复制当前 A 内容，并保留 A/B 两个非激活槽
        String slotB = "{\"geometry\":{},\"furniture\":[],\"cart\":[]}";
        when(schemes.find("FLOOR", "Z1")).thenReturn(new OfficeRoomSchemeMapper.Row("A", "{\"B\":" + slotB + "}", null));
        var result = service.activate("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "C"));
        assertEquals("C", result.scheme().activeSlot());
        assertEquals(List.of("A", "B", "C"), result.scheme().slots());
        var savedJson = ArgumentCaptor.forClass(String.class);
        verify(schemes).save(eq("FLOOR"), eq("Z1"), eq("C"), savedJson.capture());
        var slots = json.readTree(savedJson.getValue());
        assertTrue(slots.has("A"));
        assertTrue(slots.has("B"));
        assertFalse(slots.has("C"));
        // 三种方案已全部创建：状态返回 A/B/C，且不能再新增
        when(schemes.find("FLOOR", "Z1")).thenReturn(new OfficeRoomSchemeMapper.Row("C", savedJson.getValue(), null));
        var state = service.state("FLOOR", "Z1");
        assertEquals(List.of("A", "B", "C"), state.slots());
        assertTrue(state.alternativeSaved());
        assertThrows(BusinessException.class,
            () -> service.activate("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "D")));
    }

    @Test void planCChoiceCanConfirmAndCancel() throws Exception {
        savedCanvas();
        String inactive = "{\"A\":{\"geometry\":{},\"furniture\":[],\"cart\":[]},"
            + "\"B\":{\"geometry\":{},\"furniture\":[],\"cart\":[]}}";
        when(schemes.find("FLOOR", "Z1")).thenReturn(
            new OfficeRoomSchemeMapper.Row("C", inactive, null),
            new OfficeRoomSchemeMapper.Row("C", inactive, "C"));
        var service = roomService();

        var confirmed = service.confirmChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "C"));
        assertEquals("C", confirmed.confirmedSlot());
        assertEquals(List.of("A", "B", "C"), confirmed.slots());
        verify(schemes).setConfirmedSlot("FLOOR", "Z1", "C");

        var cancelled = service.cancelChoice("FLOOR", new OfficeSchemeDtos.Change("Z1", 4, "TOKEN-B", "C"));
        assertNull(cancelled.confirmedSlot());
        assertEquals(List.of("A", "B", "C"), cancelled.slots());
        verify(schemes).setConfirmedSlot("FLOOR", "Z1", null);
        verify(canvasRecords, times(2)).retireProposalConfirmations("FLOOR");
    }

    @Test void legacySingleInactiveSlotIsReadAsMap() throws Exception {
        savedCanvas();
        String legacy = "{\"geometry\":{},\"furniture\":[],\"cart\":[]}";
        when(schemes.find("FLOOR", "Z1")).thenReturn(new OfficeRoomSchemeMapper.Row("B", legacy, null));
        var state = roomService().state("FLOOR", "Z1");
        assertEquals("B", state.activeSlot());
        assertEquals(List.of("A", "B"), state.slots());
        var slots = roomService().slots("FLOOR", "Z1");
        assertEquals(List.of("A", "B"), List.copyOf(slots.bySlot().keySet()));
    }

    @Test void unconfirmedChoiceInvalidatesLatestEvenWhenCanvasIsUnchanged() throws Exception {
        savedCanvas();
        var service = proposalService();
        when(schemes.findUnconfirmedZoneIds("FLOOR")).thenReturn(List.of());
        service.confirm("FLOOR", new OfficeProposalConfirmationService.Request(4, "TOKEN-B"));
        var row = ArgumentCaptor.forClass(OfficeProposalConfirmationMapper.Row.class);
        verify(confirmations).insert(row.capture());
        when(confirmations.latest("FLOOR")).thenReturn(row.getValue());
        assertTrue(service.latest("FLOOR").current());
        when(schemes.findUnconfirmedZoneIds("FLOOR")).thenReturn(List.of("Z1"));
        assertFalse(service.latest("FLOOR").current());
    }
}
