package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAnalysisDto;
import com.rsdp.officeproduct.importer.office.service.OfficeRequirementPreviewService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MultipartHttpServletRequest;

import java.util.Arrays;
import java.util.List;

@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/requirements/analyze")
@RequiredArgsConstructor
public class OfficeRequirementAnalysisController {
    private final OfficeRequirementPreviewService previewService;

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<OfficeRequirementAnalysisDto> analyze(@PathVariable String projectId, HttpServletRequest request) {
        List<MultipartFile> files = request instanceof MultipartHttpServletRequest multipart
            ? multipart.getFiles("files") : List.of();
        String[] ids = request.getParameterValues("attachmentIds");
        List<String> attachmentIds = ids == null ? List.of() : Arrays.asList(ids);
        return Result.ok(previewService.analyze(projectId, files, attachmentIds));
    }
}
