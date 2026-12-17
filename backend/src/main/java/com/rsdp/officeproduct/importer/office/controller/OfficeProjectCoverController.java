package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectCoverService;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/reference-image")
@RequiredArgsConstructor
public class OfficeProjectCoverController {

    private final OfficeProjectCoverService coverService;

    @GetMapping
    public ResponseEntity<Resource> get(@PathVariable String projectId) {
        OfficeProjectCoverService.ProjectCover cover = coverService.find(projectId);
        if (cover == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok()
            .cacheControl(CacheControl.noStore())
            .contentType(cover.mediaType())
            .body(new FileSystemResource(cover.path()));
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<Void> upload(@PathVariable String projectId, @RequestPart("file") MultipartFile file) {
        coverService.save(projectId, file);
        return Result.ok(null);
    }
}
