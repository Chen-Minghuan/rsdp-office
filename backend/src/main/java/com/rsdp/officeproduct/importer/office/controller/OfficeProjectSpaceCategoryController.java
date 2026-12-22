package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpaceCategory;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/space-categories")
@RequiredArgsConstructor
public class OfficeProjectSpaceCategoryController {
    private final OfficeProjectService projects;

    @GetMapping
    public Result<List<OfficeSpaceCategory>> list(@PathVariable String projectId) {
        return Result.ok(projects.listSpaceCategories(projectId));
    }

    @PostMapping
    public Result<OfficeSpaceCategory> activate(@PathVariable String projectId, @RequestBody OfficeSpaceCategory.Change change) {
        return Result.ok(projects.setSpaceCategoryAvailable(projectId, change.name(), true));
    }

    @PostMapping("/rename")
    public Result<OfficeSpaceCategory> rename(@PathVariable String projectId, @RequestBody OfficeSpaceCategory.Rename change) {
        return Result.ok(projects.renameSpaceCategory(projectId, change.name(), change.newName()));
    }

    @PostMapping("/remove")
    public Result<OfficeSpaceCategory> remove(@PathVariable String projectId, @RequestBody OfficeSpaceCategory.Change change) {
        return Result.ok(projects.setSpaceCategoryAvailable(projectId, change.name(), false));
    }
}
