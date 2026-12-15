package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.auth.AuthFilter;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.service.OfficePriceStream;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService.ProjectPricing;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService.UpdateProject;
import com.rsdp.officeproduct.importer.office.service.OfficePricingService.WorkspacePricing;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/office")
public class OfficePricingController {
    private final OfficePricingService pricing;
    private final OfficePriceStream stream;

    @GetMapping(value = "/projects/{projectId}/price-events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<SseEmitter> priceEvents(@PathVariable String projectId,
            @RequestAttribute(value = AuthFilter.SESSION_ID, required = false) String sessionId) {
        try {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore().noTransform())
                .header("X-Accel-Buffering", "no").body(stream.subscribe(projectId, sessionId));
        } catch (AccessDeniedException denied) {
            return ResponseEntity.status(403).build();
        }
    }

    @GetMapping("/workspace/pricing")
    public ResponseEntity<Result<WorkspacePricing>> workspace() {
        return noStore(pricing.workspace());
    }

    @PutMapping("/workspace/pricing")
    public ResponseEntity<Result<WorkspacePricing>> updateWorkspace(@RequestBody WorkspacePricing input) {
        return noStore(pricing.updateWorkspace(input));
    }

    @GetMapping("/projects/{projectId}/pricing")
    public ResponseEntity<Result<ProjectPricing>> project(@PathVariable String projectId) {
        return noStore(pricing.project(projectId));
    }

    @PutMapping("/projects/{projectId}/pricing")
    public ResponseEntity<Result<ProjectPricing>> updateProject(@PathVariable String projectId, @RequestBody UpdateProject input) {
        return noStore(pricing.updateProject(projectId, input));
    }

    private static <T> ResponseEntity<Result<T>> noStore(T result) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Result.ok(result));
    }
}
