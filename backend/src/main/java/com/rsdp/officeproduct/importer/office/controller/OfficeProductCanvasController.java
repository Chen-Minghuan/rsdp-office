package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductCanvasDtos;
import com.rsdp.officeproduct.importer.office.service.OfficeProductCanvasService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/office")
@RequiredArgsConstructor
public class OfficeProductCanvasController {
    private final OfficeProductCanvasService productCanvas;

    @GetMapping("/floors/{floorId}/product-canvas")
    public Result<OfficeProductCanvasDtos.Context> context(@PathVariable String floorId,
                                                           @RequestParam String zoneId,
                                                           @RequestParam(required = false) Integer revision) {
        return Result.ok(productCanvas.context(floorId, zoneId, revision));
    }
}
