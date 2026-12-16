package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectActivityService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectActivityService.Page;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectActivityService.Type;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/office/project-activity")
public class OfficeProjectActivityController {
    private final OfficeProjectActivityService activity;

    @GetMapping
    public ResponseEntity<Result<Page>> list(
            @RequestParam(required = false) String workspaceId,
            @RequestParam(required = false) String projectId,
            @RequestParam(required = false) Type type,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "false") boolean allDates,
            @RequestParam(required = false) String before,
            @RequestParam(defaultValue = "20") int limit) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(
            Result.ok(activity.list(workspaceId, projectId, type, from, to, allDates, before, limit)));
    }
}
