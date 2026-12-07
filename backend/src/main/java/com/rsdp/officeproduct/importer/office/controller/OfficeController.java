package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import com.rsdp.officeproduct.importer.office.service.OfficeService;
import com.rsdp.officeproduct.importer.office.service.OfficeSpaceReviewService;
import com.rsdp.officeproduct.importer.office.service.L2AssetJobService;
import com.rsdp.officeproduct.importer.office.service.OfficeModuleRecommendationService;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.ResponseEntity;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/office")
@RequiredArgsConstructor
public class OfficeController {

    private final OfficeService officeService;
    private final OfficeProjectAccessService projectAccess;
    private final OfficeModuleRecommendationService moduleRecommendations;
    private final OfficeSpaceReviewService spaceReviewService;
    private final L2AssetJobService l2AssetJobs;

    /** 缺失 L2 资产时入队；幂等，重复调用返回当前状态。 */
    @PostMapping("/l2-assets/{productId}")
    public Result<L2AssetJobDto> enqueueL2Asset(@PathVariable String productId) {
        return Result.ok(l2AssetJobs.enqueue(productId));
    }

    @GetMapping("/l2-assets")
    public Result<List<L2AssetJobDto>> l2AssetStatuses(@RequestParam String productIds) {
        return Result.ok(l2AssetJobs.statuses(List.of(productIds.split(","))));
    }

    @GetMapping("/l2-assets/{productId}/preview")
    public Result<Map<String, Object>> l2AssetPreview(@PathVariable String productId) {
        return Result.ok(l2AssetJobs.preview(productId));
    }

    @GetMapping("/l2-assets/{productId}/file/{view}")
    public ResponseEntity<FileSystemResource> l2AssetFile(@PathVariable String productId, @PathVariable String view) {
        MediaType type = "model".equals(view) ? MediaType.parseMediaType("model/gltf-binary") : MediaType.IMAGE_PNG;
        return ResponseEntity.ok().contentType(type).body(new FileSystemResource(l2AssetJobs.assetFile(productId, view)));
    }

    @PostMapping("/floors/{floorId}/spaces/{spaceId}/review-confirm")
    public Result<SpaceReviewConfirmResult> confirmSpaceReview(@PathVariable String floorId, @PathVariable String spaceId,
                                                                @RequestBody SpaceReviewConfirmRequest request) {
        return Result.ok(spaceReviewService.confirm(floorId, spaceId, request));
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
    public Result<List<OfficeProductDto>> listProducts() {
        return Result.ok(officeService.listOfficeProducts());
    }

    @PostMapping("/projects/{projectId}/proposal/catalog-check")
    public Result<Void> checkProposalCatalog(@PathVariable String projectId) {
        officeService.checkProposalCatalog(projectId);
        return Result.ok(null);
    }

    @PostMapping("/projects/{projectId}/proposal/export")
    public void exportProposal(@PathVariable String projectId, HttpServletResponse response) throws IOException {
        projectAccess.requireFloorPermission(projectId, OfficeProjectPermission.EXPORT_PROJECT);
        List<CartItemDto> cart = officeService.listCart(projectId);
        List<OfficeProductDto> products = officeService.listOfficeProducts();

        response.setContentType("text/csv;charset=utf-8");
        String fileName = URLEncoder.encode("RSDP_办公方案_演示BOM", StandardCharsets.UTF_8).replaceAll("\\+", "%20");
        response.setHeader("Content-disposition", "attachment;filename=" + fileName + ".csv");

        StringBuilder sb = new StringBuilder();
        sb.append("\uFEFF");
        sb.append("空间区域,演示商品ID,商品名称,规格,数量,参考单价,参考小计\r\n");
        for (CartItemDto item : cart) {
            OfficeProductDto p = products.stream()
                .filter(x -> x.getId().equals(item.getProductId())).findFirst().orElse(null);
            sb.append(quote(item.getZoneName())).append(",");
            sb.append(quote(p != null ? p.getId() : item.getProductId())).append(",");
            sb.append(quote(p != null ? p.getName() : "")).append(",");
            sb.append(quote(p != null ? p.getVariant() : "")).append(",");
            sb.append(item.getQty()).append(",");
            var price = p == null ? null : p.getPrice();
            boolean priced = price != null && price.signum() > 0;
            sb.append(priced ? price.toPlainString() : "").append(",");
            sb.append(priced ? price.multiply(java.math.BigDecimal.valueOf(item.getQty())).toPlainString() : "").append("\r\n");
        }
        response.getWriter().write(sb.toString());
    }

    @PostMapping("/projects/{projectId}/reset")
    public Result<Void> resetProject(@PathVariable String projectId) {
        officeService.resetProjectData(projectId);
        return Result.ok(null);
    }

    private String quote(String value) {
        String v = value == null ? "" : value.replace("\"", "\"\"");
        return "\"" + v + "\"";
    }
}
