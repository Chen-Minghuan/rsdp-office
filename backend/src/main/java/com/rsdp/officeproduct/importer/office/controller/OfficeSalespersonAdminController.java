package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.WorkspaceUserDto;
import com.rsdp.officeproduct.importer.office.service.OfficeSalespersonService;
import com.rsdp.officeproduct.importer.office.service.OfficeSalespersonService.CreateRequest;
import com.rsdp.officeproduct.importer.office.service.OfficeSalespersonService.Salesperson;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office/admin/salespeople")
@RequiredArgsConstructor
public class OfficeSalespersonAdminController {
    private final OfficeSalespersonService service;

    @GetMapping
    public Result<List<Salesperson>> list() {
        return Result.ok(service.list());
    }

    @PostMapping
    public Result<WorkspaceUserDto> create(@RequestBody CreateRequest request) {
        return Result.ok(service.create(request));
    }

    public record VisibilityRequest(Boolean visible) {}

    @PutMapping("/{salespersonId}/dealers/{workspaceId}")
    public Result<Void> setVisibility(@PathVariable String salespersonId, @PathVariable String workspaceId,
                                      @RequestBody VisibilityRequest request) {
        service.setVisibility(salespersonId, workspaceId, request.visible());
        return Result.ok(null);
    }
}
