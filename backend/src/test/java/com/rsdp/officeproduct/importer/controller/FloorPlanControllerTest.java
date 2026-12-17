package com.rsdp.officeproduct.importer.controller;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.GlobalExceptionHandler;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.office.service.SpaceFloorModeService;
import com.rsdp.officeproduct.importer.service.FloorPlanDimensionService;
import com.rsdp.officeproduct.importer.service.FloorPlanJobService;
import com.rsdp.officeproduct.importer.service.FloorPlanService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class FloorPlanControllerTest {
    @Test
    void rejectsAnalysisForDocumentManualFloorBeforeStartingRecognition() throws Exception {
        FloorPlanService floorPlanService = mock(FloorPlanService.class);
        FloorPlanDimensionService dimensionService = mock(FloorPlanDimensionService.class);
        FloorPlanJobService jobService = mock(FloorPlanJobService.class);
        SpaceFloorModeService modeService = mock(SpaceFloorModeService.class);
        doThrow(new BusinessException("当前楼层已选择文档手画空间，不能再上传图纸"))
            .when(modeService).requireDrawingAllowed("OFLR-1");
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new FloorPlanController(
            floorPlanService, dimensionService, jobService, new VisionProperties(), modeService))
            .setControllerAdvice(new GlobalExceptionHandler()).build();

        mvc.perform(multipart("/api/v1/floor-plan/analyze")
                .file(new MockMultipartFile("image", "a.png", "image/png", new byte[100]))
                .param("projectId", "OFLR-1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.code").value(400))
            .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("不能再上传图纸")));

        verify(floorPlanService, never()).analyze(any(), any(), any(), any(), any(), any(), anyInt());
        verify(jobService, never()).start(any(), any(), any(), any(), anyInt());
    }
}
