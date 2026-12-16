package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import com.rsdp.officeproduct.importer.office.service.OfficeProposalConfirmationService;
import com.rsdp.officeproduct.importer.office.service.OfficeService;
import com.rsdp.officeproduct.importer.office.service.OfficeSpaceReviewService;
import com.rsdp.officeproduct.importer.office.service.OfficeModuleRecommendationService;
import com.rsdp.officeproduct.importer.office.service.ProposalCsvBuilder;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@RequestMapping("/api/v1/office")
@RequiredArgsConstructor
public class OfficeController {

    private final OfficeService officeService;
    private final OfficeProjectAccessService projectAccess;
    private final OfficeModuleRecommendationService moduleRecommendations;
    private final OfficeSpaceReviewService spaceReviewService;
    private final OfficeProposalConfirmationService proposalConfirmations;

    @PostMapping("/floors/{floorId}/spaces/{spaceId}/review-confirm")
    public Result<SpaceReviewConfirmResult> confirmSpaceReview(@PathVariable String floorId, @PathVariable String spaceId,
                                                                @RequestBody SpaceReviewConfirmRequest request) {
        return Result.ok(spaceReviewService.confirm(floorId, spaceId, request));
    }

    @PostMapping("/floors/{floorId}/spaces/{zoneId}/clear-content")
    public Result<SpaceContentClearResult> clearSpaceContent(@PathVariable String floorId, @PathVariable String zoneId,
                                                              @RequestBody SpaceContentClearRequest request) {
        return Result.ok(officeService.clearSpaceContent(floorId, zoneId, request));
    }

    @PostMapping("/floors/{floorId}/spaces/review-confirm-all")
    public Result<SpaceReviewConfirmAllResult> confirmAllSpaceReviews(@PathVariable String floorId,
                                                                      @RequestBody SpaceReviewConfirmRequest request) {
        return Result.ok(spaceReviewService.confirmAll(floorId, request));
    }

    @PostMapping("/projects/{projectId}/module-recommendations")
    public Result<ModuleRecommendationDto> recommendModules(@PathVariable String projectId, @RequestBody ModuleRecommendationRequest request) {
        return Result.ok(moduleRecommendations.recommend(projectId, request));
    }

    @PostMapping(value = "/projects/{projectId}/module-recommendations/style", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<ModuleRecommendationDto> recommendStyles(@PathVariable String projectId,
                                                           @RequestPart("request") ModuleStyleRecommendationRequest request,
                                                           @RequestPart(value = "image", required = false) MultipartFile image) {
        return Result.ok(moduleRecommendations.recommendStyles(projectId, request, image));
    }

    @PostMapping("/projects/{projectId}/module-products")
    public Result<ModuleRecommendationDto.Selection> selectModuleProduct(@PathVariable String projectId, @RequestBody ModuleRecommendationRequest request) {
        projectAccess.requireFloorPermission(projectId, OfficeProjectPermission.EDIT);
        return Result.ok(moduleRecommendations.select(projectId, request));
    }

    @GetMapping("/projects/{projectId}/canvas")
    public Result<CanvasDto> getCanvas(@PathVariable String projectId) {
        return Result.ok(officeService.getCanvas(projectId));
    }

    @PutMapping("/projects/{projectId}/canvas")
    public Result<CanvasDto> saveCanvas(@PathVariable String projectId, @RequestBody SaveCanvasRequest request) {
        request.setProjectId(projectId);
        return Result.ok(officeService.saveCanvas(request));
    }

    @PutMapping("/projects/{projectId}/canvas/cart-transaction")
    public Result<CanvasCartTransaction.Result> saveCanvasAndCart(@PathVariable String projectId,
                                                                @RequestBody CanvasCartTransaction request) {
        return Result.ok(officeService.saveCanvasAndCart(projectId, request));
    }

    @PutMapping("/floors/{floorId}/spaces/{zoneId}/customer-comment")
    public Result<CanvasDto> saveCustomerComment(@PathVariable String floorId, @PathVariable String zoneId,
                                                  @RequestBody SaveCustomerCommentRequest request) {
        return Result.ok(officeService.saveCustomerComment(floorId, zoneId, request));
    }

    @GetMapping("/projects/{projectId}/cart")
    public Result<List<CartItemDto>> listCart(@PathVariable String projectId) {
        return Result.ok(officeService.listCart(projectId));
    }

    @PostMapping("/projects/{projectId}/cart")
    public Result<CartItemDto> addCartItem(@PathVariable String projectId, @RequestBody CartItemDto dto,
                                          @RequestHeader(value = "X-Office-Scheme", required = false) String schemeToken) {
        return Result.ok(officeService.addCartItem(projectId, dto, schemeToken));
    }

    @PutMapping("/projects/{projectId}/cart/{lineId}")
    public Result<CartItemDto> updateCartItem(@PathVariable String projectId, @PathVariable String lineId,
                                              @RequestParam Integer qty,
                                              @RequestHeader(value = "X-Office-Scheme", required = false) String schemeToken) {
        return Result.ok(officeService.updateCartItemQty(projectId, lineId, qty, schemeToken));
    }

    @DeleteMapping("/projects/{projectId}/cart/{lineId}")
    public Result<Void> deleteCartItem(@PathVariable String projectId, @PathVariable String lineId,
                                      @RequestHeader(value = "X-Office-Scheme", required = false) String schemeToken) {
        officeService.deleteCartItem(projectId, lineId, schemeToken);
        return Result.ok(null);
    }

    @DeleteMapping("/projects/{projectId}/cart")
    public Result<Void> clearCart(@PathVariable String projectId,
                                  @RequestHeader(value = "X-Office-Scheme", required = false) String schemeToken) {
        officeService.clearCart(projectId, schemeToken);
        return Result.ok(null);
    }

    @GetMapping("/products")
    public Result<List<OfficeProductDto>> listProducts(@RequestParam(required = false) String floorId,
                                                      HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        return Result.ok(floorId == null ? officeService.listOfficeProducts() : officeService.listFloorProducts(floorId));
    }

    @PostMapping("/projects/{projectId}/proposal/catalog-check")
    public Result<Void> checkProposalCatalog(@PathVariable String projectId) {
        officeService.checkProposalCatalog(projectId);
        return Result.ok(null);
    }

    @GetMapping("/projects/{projectId}/proposal/export-preview")
    public Result<ProposalCsvBuilder.Preview> previewProposalExport(@PathVariable String projectId,
                                                                      @RequestParam(required = false) String confirmationId) {
        projectAccess.requireFloorPermission(projectId, OfficeProjectPermission.EXPORT_PROJECT);
        String currentId = requireCurrentProposalConfirmation(projectId, confirmationId);
        var preview = officeService.proposalCsvPreview(projectId);
        requireCurrentProposalConfirmation(projectId, currentId);
        return Result.ok(preview);
    }

    @PostMapping("/projects/{projectId}/proposal/export")
    public void exportProposal(@PathVariable String projectId, @RequestParam(required = false) String confirmationId,
                                HttpServletResponse response) throws IOException {
        projectAccess.requireFloorPermission(projectId, OfficeProjectPermission.EXPORT_PROJECT);
        if (confirmationId != null) requireCurrentProposalConfirmation(projectId, confirmationId);
        String csv = officeService.proposalCsv(projectId);
        if (confirmationId != null) requireCurrentProposalConfirmation(projectId, confirmationId);

        response.setContentType("text/csv;charset=utf-8");
        String fileName = URLEncoder.encode("RSDP_办公方案_演示BOM", StandardCharsets.UTF_8).replaceAll("\\+", "%20");
        response.setHeader("Content-disposition", "attachment;filename=" + fileName + ".csv");
        response.getWriter().write(csv);
    }

    private String requireCurrentProposalConfirmation(String floorId, String expectedId) {
        var current = proposalConfirmations.latest(floorId);
        if (current == null || !current.current() || expectedId != null && !expectedId.equals(current.confirmationId())) {
            throw new BusinessException(409, "方案确认已变化，请重新确认并预览方案清单");
        }
        return current.confirmationId();
    }

    @PostMapping("/projects/{projectId}/reset")
    public Result<Void> resetProject(@PathVariable String projectId) {
        officeService.resetProjectData(projectId);
        return Result.ok(null);
    }
}
