package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.office.dto.OfficeProductCanvasDtos;
import com.rsdp.officeproduct.importer.office.service.OfficeProductCanvasService;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class OfficeProductCanvasControllerTest {
    @Test
    void exposesProductCanvasContextWithRevision() throws Exception {
        OfficeProductCanvasService service = mock(OfficeProductCanvasService.class);
        when(service.context("FLOOR-1", "Z1", 5)).thenReturn(new OfficeProductCanvasDtos.Context(
            "PROJECT-1", "办公总部", "FLOOR-1", "一层", "Z1", "会议室", 5, "TOKEN-1",
            new OfficeProductCanvasDtos.Scheme("A", null, false, List.of("A")),
            false, true, true, null, true,
            List.of(new OfficeProductCanvasDtos.Furniture("F1", "会议桌", 100, 200, 1800, 900, 0,
                true, "SKU-1", "胡桃木会议桌", "1800×900", new BigDecimal("2600"), null))));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeProductCanvasController(service)).build();

        mvc.perform(get("/api/v1/office/floors/FLOOR-1/product-canvas")
                .param("zoneId", "Z1").param("revision", "5"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.projectId").value("PROJECT-1"))
            .andExpect(jsonPath("$.data.floorName").value("一层"))
            .andExpect(jsonPath("$.data.zoneName").value("会议室"))
            .andExpect(jsonPath("$.data.scheme.activeSlot").value("A"))
            .andExpect(jsonPath("$.data.canFormalSelect").value(true))
            .andExpect(jsonPath("$.data.furniture[0].productName").value("胡桃木会议桌"));
        verify(service).context("FLOOR-1", "Z1", 5);
    }
}
