package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.WorkspaceUserDto;
import com.rsdp.officeproduct.importer.office.service.OfficeWorkspaceService;
import com.rsdp.officeproduct.importer.office.service.OfficeWorkspaceService.CreateDataEntryRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
public class OfficeDataEntryAdminController {
    private final OfficeWorkspaceService workspaceService;

    @PostMapping("/api/v1/office/admin/data-entry-users")
    public Result<WorkspaceUserDto> create(@RequestBody CreateDataEntryRequest request) {
        return Result.ok(workspaceService.adminCreateDataEntryUser(request));
    }
}
