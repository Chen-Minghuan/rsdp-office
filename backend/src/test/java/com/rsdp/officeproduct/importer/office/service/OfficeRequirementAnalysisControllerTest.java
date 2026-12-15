package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.controller.OfficeRequirementAnalysisController;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAnalysisDto;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class OfficeRequirementAnalysisControllerTest {
    @Test
    void returnsEditableConclusionFromExistingIdsAndUploadedFiles() throws Exception {
        OfficeRequirementPreviewService service = mock(OfficeRequirementPreviewService.class);
        OfficeRequirementAnalysisDto dto = new OfficeRequirementAnalysisDto();
        dto.setConclusion("1、开放办公区 60 工位");
        when(service.analyze(eq("OPRJ-1"), any(), eq(List.of("OPRA-1")))).thenReturn(dto);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeRequirementAnalysisController(service)).build();
        MockMultipartFile file = new MockMultipartFile(
            "files", "新增.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8));

        mvc.perform(multipart("/api/v1/office/projects/OPRJ-1/requirements/analyze")
                .file(file).param("attachmentIds", "OPRA-1"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.conclusion").value("1、开放办公区 60 工位"));

        verify(service).analyze(eq("OPRJ-1"), any(), eq(List.of("OPRA-1")));
    }
}
