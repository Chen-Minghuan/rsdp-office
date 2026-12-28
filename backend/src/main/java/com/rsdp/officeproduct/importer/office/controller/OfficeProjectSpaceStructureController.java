package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.SpaceDocumentInspectDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDraftDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
import com.rsdp.officeproduct.importer.office.service.SpaceStructureParseService;
import com.rsdp.officeproduct.importer.office.service.SpaceStructureService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/space-structure")
@RequiredArgsConstructor
public class OfficeProjectSpaceStructureController {
    private final SpaceStructureService structureService;
    private final SpaceStructureParseService parseService;

    @GetMapping
    public Result<SpaceStructureDto> get(@PathVariable String projectId) {
        return Result.ok(structureService.get(projectId));
    }

    @PutMapping
    public Result<SpaceStructureDto> save(@PathVariable String projectId, @RequestBody SpaceStructureDto request) {
        return Result.ok(structureService.save(projectId, request));
    }

    public record ReorderSpacesRequest(Integer revision, java.util.List<String> spaceIds) {}

    @PutMapping("/floors/{floorId}/order")
    public Result<SpaceStructureDto> reorderSpaces(@PathVariable String projectId, @PathVariable String floorId,
                                                  @RequestBody ReorderSpacesRequest request) {
        structureService.reorderFloorSpaces(projectId, floorId,
            request == null ? null : request.revision(), request == null ? null : request.spaceIds());
        return Result.ok(structureService.get(projectId));
    }

    @PostMapping(value = "/inspect", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<SpaceDocumentInspectDto> inspect(@PathVariable String projectId,
                                                   @RequestPart("file") MultipartFile file) {
        return Result.ok(parseService.inspect(projectId, file));
    }

    @PostMapping(value = "/parse", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<SpaceStructureDraftDto> parse(@PathVariable String projectId,
                                                @RequestPart("file") MultipartFile file,
                                                @RequestParam(required = false) String pages) {
        return Result.ok(parseService.parse(projectId, file, pages));
    }
}
