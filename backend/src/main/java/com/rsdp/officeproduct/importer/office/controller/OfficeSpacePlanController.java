package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Floor;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Update;
import com.rsdp.officeproduct.importer.office.service.OfficeSpacePlanService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/space-plan")
@RequiredArgsConstructor
public class OfficeSpacePlanController {

    private final OfficeSpacePlanService plans;

    @GetMapping
    public Result<List<Floor>> read(@PathVariable String projectId) {
        return Result.ok(plans.read(projectId));
    }

    @PutMapping
    public Result<List<Floor>> save(@PathVariable String projectId, @RequestBody Update request) {
        return Result.ok(plans.save(projectId, request));
    }
}
