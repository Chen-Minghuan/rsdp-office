package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerOversightDto.Detail;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerOversightDto.Overview;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerOversightDto.ProjectDetail;
import com.rsdp.officeproduct.importer.office.service.OfficeDealerOversightService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office/admin/dealer-oversight")
@RequiredArgsConstructor
public class OfficeDealerOversightController {
    private final OfficeDealerOversightService service;

    @GetMapping
    public ResponseEntity<Result<List<Overview>>> list() {
        return noStore(service.list());
    }

    @GetMapping("/{workspaceId}")
    public ResponseEntity<Result<Detail>> detail(@PathVariable String workspaceId) {
        return noStore(service.detail(workspaceId));
    }

    @GetMapping("/{workspaceId}/projects/{projectId}")
    public ResponseEntity<Result<ProjectDetail>> project(@PathVariable String workspaceId, @PathVariable String projectId) {
        return noStore(service.project(workspaceId, projectId));
    }

    private static <T> ResponseEntity<Result<T>> noStore(T data) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Result.ok(data));
    }
}
