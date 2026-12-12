package com.rsdp.officeproduct.importer.office.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanAnalysisResponse;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.service.FloorPlanService;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;
import java.util.Objects;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class OfficeLayoutReferenceControllerTest {
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final FloorPlanService floorPlans = mock(FloorPlanService.class);
    private final QwenVisionClient vision = mock(QwenVisionClient.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        var plan = new FloorPlanAnalysisResponse();
        plan.setProjectId("F1");
        plan.setAnalysisRevision(2);
        when(floorPlans.getAnalysis("A1", null)).thenReturn(plan);
        when(vision.recognizeFurniture(any(), anyList(), any())).thenReturn(List.of());
        mvc = MockMvcBuilders.standaloneSetup(new OfficeLayoutReferenceController(access, floorPlans, vision, objectMapper)).build();
    }

    @Test
    void passesValidatedSpaceContextToVisionClient() throws Exception {
        mvc.perform(request("{\"cropWidthMm\":4000,\"cropDepthMm\":2000,\"roomWidthMm\":3800,"
                + "\"roomDepthMm\":1900,\"roomAreaM2\":7.2}"))
            .andExpect(status().isOk());
        var captor = ArgumentCaptor.forClass(QwenVisionClient.SpaceContext.class);
        verify(vision).recognizeFurniture(any(), anyList(), captor.capture());
        var context = captor.getValue();
        assertNotNull(context);
        assertEquals(4000, context.cropWidthMm(), 1e-9);
        assertEquals(2000, context.cropDepthMm(), 1e-9);
        assertEquals(3800, context.roomWidthMm(), 1e-9);
        assertEquals(1900, context.roomDepthMm(), 1e-9);
        assertEquals(7.2, context.roomAreaM2(), 1e-9);
    }

    @Test
    void acceptsScaleOnlyWhenRoomFieldsAreAbsent() throws Exception {
        mvc.perform(request("{\"cropWidthMm\":4000,\"cropDepthMm\":2000}")).andExpect(status().isOk());
        var captor = ArgumentCaptor.forClass(QwenVisionClient.SpaceContext.class);
        verify(vision).recognizeFurniture(any(), anyList(), captor.capture());
        var context = captor.getValue();
        assertNotNull(context);
        assertEquals(4000, context.cropWidthMm(), 1e-9);
        assertNull(context.roomWidthMm());
        assertNull(context.roomDepthMm());
        assertNull(context.roomAreaM2());
    }

    @Test
    void dropsMalformedSpaceContext() throws Exception {
        var payloads = List.of(
            "\"not-an-object\"",
            "{\"cropWidthMm\":4000}",
            "{\"cropWidthMm\":\"4000\",\"cropDepthMm\":2000}",
            "{\"cropWidthMm\":99,\"cropDepthMm\":2000}",
            "{\"cropWidthMm\":4000,\"cropDepthMm\":2000,\"roomWidthMm\":3800}",
            "{\"cropWidthMm\":4000,\"cropDepthMm\":2000,\"roomWidthMm\":3800,\"roomDepthMm\":1900,\"roomAreaM2\":0}",
            "x".repeat(1025));
        for (var payload : payloads) mvc.perform(request(payload)).andExpect(status().isOk());
        var captor = ArgumentCaptor.forClass(QwenVisionClient.SpaceContext.class);
        verify(vision, times(payloads.size())).recognizeFurniture(any(), anyList(), captor.capture());
        assertTrue(captor.getAllValues().stream().allMatch(Objects::isNull));
    }

    @Test
    void stillReturnsMarksWithNoSpaceContext() throws Exception {
        mvc.perform(request(null)).andExpect(status().isOk());
        verify(vision).recognizeFurniture(any(), anyList(), isNull());
    }

    private org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder request(String spaceContext) {
        var request = multipart("/api/v1/office/floors/F1/layout-reference/recognize");
        request.file(new MockMultipartFile("image", "room.png", "image/png", new byte[]{1}));
        request.param("analysisId", "A1");
        request.param("revision", "2");
        if (spaceContext != null) request.param("spaceContext", spaceContext);
        return request;
    }
}
