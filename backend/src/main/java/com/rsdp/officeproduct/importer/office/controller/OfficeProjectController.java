package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeFloorRequest;
import com.rsdp.officeproduct.importer.office.dto.CreateOfficeProjectRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeFloorDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectBudgetDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectStatusDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectMemberDto;
import com.rsdp.officeproduct.importer.office.dto.UpdateOfficeProjectRequest;
import com.rsdp.officeproduct.importer.office.dto.UpdateOfficeRequirementsRequest;
import com.rsdp.officeproduct.importer.office.dto.UpdateProjectMembersRequest;
import com.rsdp.officeproduct.importer.office.dto.UpdateProjectReferencesRequest;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectService;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaTypeFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/office/projects")
@RequiredArgsConstructor
public class OfficeProjectController {

    private final OfficeProjectService projectService;

    @GetMapping
    public Result<List<OfficeProjectDto>> listProjects(@RequestParam(defaultValue = "true") boolean includeBudget) {
        return Result.ok(includeBudget ? projectService.listProjects() : projectService.listProjects(false));
    }

    @GetMapping("/budgets")
    public Result<Map<String, OfficeProjectBudgetDto>> listProjectBudgets() {
        return Result.ok(projectService.listProjectBudgets());
    }

    @PostMapping
    public Result<OfficeProjectDto> createProject(@RequestBody CreateOfficeProjectRequest request) {
        return Result.ok(projectService.createProject(request));
    }

    @PostMapping("/{projectId}/floors")
    public Result<OfficeFloorDto> addFloor(@PathVariable String projectId, @RequestBody CreateOfficeFloorRequest request) {
        return Result.ok(projectService.addFloor(projectId, request));
    }

    @PatchMapping("/{projectId}")
    public Result<OfficeProjectDto> updateProject(@PathVariable String projectId,
                                                   @RequestBody UpdateOfficeProjectRequest request) {
        return Result.ok(projectService.updateProject(projectId, request));
    }

    @PatchMapping("/{projectId}/status")
    public Result<OfficeProjectStatusDto> updateStatus(@PathVariable String projectId,
                                                      @RequestBody OfficeProjectStatusDto request) {
        return Result.ok(new OfficeProjectStatusDto(projectService.updateStatus(projectId,
            request == null ? null : request.status())));
    }

    @PatchMapping("/{projectId}/floors/{floorId}")
    public Result<OfficeFloorDto> updateFloor(@PathVariable String projectId, @PathVariable String floorId,
                                               @RequestBody CreateOfficeFloorRequest request) {
        return Result.ok(projectService.updateFloor(projectId, floorId, request));
    }

    @DeleteMapping("/{projectId}/floors/{floorId}")
    public Result<Void> deleteFloor(@PathVariable String projectId, @PathVariable String floorId) {
        projectService.deleteFloor(projectId, floorId);
        return Result.ok(null);
    }

    @PatchMapping("/{projectId}/requirements")
    public Result<OfficeProjectDto> updateRequirements(@PathVariable String projectId,
                                                        @RequestBody UpdateOfficeRequirementsRequest request) {
        return Result.ok(projectService.updateRequirements(projectId, request));
    }

    @GetMapping("/{projectId}/members")
    public Result<List<ProjectMemberDto>> listMembers(@PathVariable String projectId) {
        return Result.ok(projectService.listMembers(projectId));
    }

    @PutMapping("/{projectId}/members")
    public Result<OfficeProjectDto> replaceMembers(@PathVariable String projectId,
                                                    @RequestBody UpdateProjectMembersRequest request) {
        return Result.ok(projectService.replaceMembers(projectId, request));
    }

    @PutMapping("/{projectId}/floors/{floorId}/references")
    public Result<OfficeFloorDto> updateFloorReferences(@PathVariable String projectId, @PathVariable String floorId,
                                                        @RequestBody UpdateProjectReferencesRequest request) {
        return Result.ok(projectService.updateFloorReferences(projectId, floorId, request));
    }

    @GetMapping("/floors/{floorId}/reference-image")
    public ResponseEntity<Resource> getFloorReferenceImage(@PathVariable String floorId, @RequestParam String url) {
        Resource image = new FileSystemResource(projectService.floorReferenceImage(floorId, url));
        var response = ResponseEntity.ok().cacheControl(CacheControl.noStore());
        MediaTypeFactory.getMediaType(image).ifPresent(response::contentType);
        return response.body(image);
    }

    @PatchMapping("/{projectId}/references")
    public Result<OfficeProjectDto> updateReferences(@PathVariable String projectId,
                                                      @RequestBody UpdateProjectReferencesRequest request) {
        return Result.ok(projectService.updateReferences(projectId, request));
    }
}
