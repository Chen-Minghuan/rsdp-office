package com.rsdp.officeproduct.importer.office.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.service.FloorPlanService;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class OfficeLayoutReferenceControllerTest {
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final OfficeProjectAccessService access = mock(OfficeProjectAccessService.class);
    private final FloorPlanService floorPlans = mock(FloorPlanService.class);
    private final QwenVisionClient vision = mock(QwenVisionClient.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        when(vision.recognizeFurniture(any(), anyList(), any())).thenReturn(List.of());
        mvc = MockMvcBuilders.standaloneSetup(new OfficeLayoutReferenceController(access, floorPlans, vision, objectMapper)).build();
    }

    @Test
    void preventsSourceCachingAndChecksAccessAgainAfterRevocation() throws Exception {
        var sourceDirectory = Files.createDirectories(Path.of(System.getProperty("user.dir"), "uploads", "floor-plan"));
        var image = Files.createTempFile(sourceDirectory, "layout-reference-test-", ".png");
        try {
            Files.write(image, new byte[]{1});
            when(floorPlans.getLayoutReferenceSourceUrl("F1", "A1", 2))
                .thenReturn("/uploads/floor-plan/" + image.getFileName());
            mvc.perform(get("/api/v1/office/floors/F1/layout-reference/source")
                    .param("analysisId", "A1").param("revision", "2"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"));

            doThrow(new AccessDeniedException("访问已撤销")).when(access).requireFloorAccess("F1");
            var controller = new OfficeLayoutReferenceController(access, floorPlans, vision, objectMapper);
            assertThrows(AccessDeniedException.class, () -> controller.source("F1", "A1", 2));
            verify(access, times(2)).requireFloorAccess("F1");
            verify(floorPlans, times(1)).getLayoutReferenceSourceUrl("F1", "A1", 2);
        } finally {
            Files.deleteIfExists(image);
        }
    }

    @Test
    void passesValidatedSpaceContextToVisionClient() throws Exception {
        mvc.perform(request("{\"cropWidthMm\":4000,\"cropDepthMm\":2000,\"roomWidthMm\":3800,"
                + "\"roomDepthMm\":1900,\"roomAreaM2\":7.2}"))
            .andExpect(status().isOk());
        verify(floorPlans).requireLayoutReferencePlan("F1", "A1", 2);
        verify(floorPlans, never()).getAnalysis(any(), any());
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
