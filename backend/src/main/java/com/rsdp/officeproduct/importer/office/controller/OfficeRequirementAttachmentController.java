package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentChangeDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentDto;
import com.rsdp.officeproduct.importer.office.service.OfficeRequirementAttachmentService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/requirements/attachments")
@RequiredArgsConstructor
public class OfficeRequirementAttachmentController {
    private final OfficeRequirementAttachmentService attachmentService;

    @GetMapping
    public Result<List<OfficeRequirementAttachmentDto>> list(@PathVariable String projectId) {
        return Result.ok(attachmentService.list(projectId));
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<OfficeRequirementAttachmentChangeDto> upload(@PathVariable String projectId,
                                                                @RequestPart("file") MultipartFile file) {
        return Result.ok(attachmentService.upload(projectId, file));
    }

    @DeleteMapping("/{attachmentId}")
    public Result<OfficeRequirementAttachmentChangeDto> delete(@PathVariable String projectId,
                                                                @PathVariable String attachmentId) {
        return Result.ok(attachmentService.delete(projectId, attachmentId));
    }
}
