package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos;
import com.rsdp.officeproduct.importer.office.dto.OfficeSchemeDtos;
import com.rsdp.officeproduct.importer.office.service.OfficeModuleRecommendationService;
import com.rsdp.officeproduct.importer.office.service.OfficeProductBundleService;
import com.rsdp.officeproduct.importer.office.service.OfficeProductBundleRenderService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import com.rsdp.officeproduct.importer.office.service.OfficeProposalConfirmationService;
import com.rsdp.officeproduct.importer.office.service.OfficeRoomSchemeService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office")
@RequiredArgsConstructor
public class OfficeProductSchemeController {
    private final OfficeRoomSchemeService rooms;
    private final OfficeProposalConfirmationService confirmations;
    private final OfficeProductBundleService bundles;
    private final OfficeProductBundleRenderService bundleRenders;
    private final OfficeModuleRecommendationService recommendations;
    private final OfficeProjectAccessService access;

    @GetMapping("/floors/{floorId}/room-scheme")
    public Result<OfficeSchemeDtos.State> state(@PathVariable String floorId, @RequestParam String zoneId) {
        return Result.ok(rooms.state(floorId, zoneId));
    }

    @PostMapping("/floors/{floorId}/room-scheme/activate")
    public Result<OfficeSchemeDtos.Result> activate(@PathVariable String floorId, @RequestBody OfficeSchemeDtos.Change change) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(rooms.activate(floorId, change));
    }

    @PostMapping("/floors/{floorId}/room-scheme/clear-selection")
    public Result<OfficeSchemeDtos.Result> clear(@PathVariable String floorId, @RequestBody OfficeSchemeDtos.Change change) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(rooms.clearSelection(floorId, change));
    }

    @PostMapping("/floors/{floorId}/room-scheme/apply-products")
    public Result<OfficeSchemeDtos.Result> apply(@PathVariable String floorId, @RequestBody OfficeProductBundleDtos.Apply apply) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(recommendations.applyRoomProducts(floorId, apply));
    }

    @PostMapping("/floors/{floorId}/room-scheme/preview-products")
    public Result<OfficeSchemeDtos.Preview> preview(@PathVariable String floorId, @RequestBody OfficeProductBundleDtos.Apply apply) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(recommendations.previewRoomProducts(floorId, apply));
    }

    @PostMapping("/floors/{floorId}/room-scheme/preview-targets")
    public Result<OfficeSchemeDtos.TargetPreview> previewTargets(@PathVariable String floorId, @RequestBody OfficeSchemeDtos.TargetPreviewRequest request) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(recommendations.previewProductTargets(floorId, request));
    }

    @GetMapping("/floors/{floorId}/room-scheme/slots")
    public Result<OfficeSchemeDtos.Slots> slots(@PathVariable String floorId, @RequestParam String zoneId) {
        access.requireFloorAccess(floorId);
        return Result.ok(rooms.slots(floorId, zoneId));
    }

    @PostMapping("/floors/{floorId}/room-scheme/confirm-choice")
    public Result<OfficeSchemeDtos.State> confirmChoice(@PathVariable String floorId, @RequestBody OfficeSchemeDtos.Change change) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(rooms.confirmChoice(floorId, change));
    }

    @PostMapping("/floors/{floorId}/room-scheme/cancel-choice")
    public Result<OfficeSchemeDtos.State> cancelChoice(@PathVariable String floorId, @RequestBody OfficeSchemeDtos.Change change) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        return Result.ok(rooms.cancelChoice(floorId, change));
    }

    @GetMapping("/floors/{floorId}/proposal-confirmation")
    public Result<OfficeProposalConfirmationService.Status> latest(@PathVariable String floorId) {
        return Result.ok(confirmations.latest(floorId));
    }

    @PostMapping("/floors/{floorId}/proposal-confirmation")
    public Result<OfficeProposalConfirmationService.Status> confirm(
        @PathVariable String floorId, @RequestBody OfficeProposalConfirmationService.Request request) {
        return Result.ok(confirmations.confirm(floorId, request));
    }

    @GetMapping("/product-bundles")
    public Result<List<OfficeProductBundleDtos.Bundle>> bundles() {
        return Result.ok(bundles.list());
    }

    @PutMapping("/product-bundles/{bundleId}")
    public Result<OfficeProductBundleDtos.Bundle> saveBundle(@PathVariable String bundleId, @RequestBody OfficeProductBundleDtos.Save save) {
        return Result.ok(bundles.save(bundleId, save));
    }

    @PutMapping("/product-bundles/{bundleId}/favorite")
    public Result<OfficeProductBundleDtos.FavoriteState> saveBundleFavorite(
        @PathVariable String bundleId, @RequestBody OfficeProductBundleDtos.FavoriteSave favorite) {
        return Result.ok(bundles.setFavorite(bundleId, favorite));
    }

    @GetMapping("/product-bundles/{bundleId}/favorite-folders")
    public Result<List<String>> bundleFavoriteFolders(@PathVariable String bundleId) {
        return Result.ok(bundles.listFavoriteFolderIds(bundleId));
    }

    @PutMapping("/product-bundles/{bundleId}/favorite-folders")
    public Result<List<String>> saveBundleFavoriteFolders(
        @PathVariable String bundleId, @RequestBody SaveBundleFavoriteFoldersRequest request) {
        return Result.ok(bundles.saveFavoriteFolders(bundleId, request.folderIds()));
    }

    @GetMapping("/product-bundles/render-models")
    public Result<com.rsdp.officeproduct.importer.service.render.RenderImageModelResolver.Options> bundleRenderModels() {
        return Result.ok(bundleRenders.modelOptions());
    }

    @GetMapping(value = "/product-bundles/{bundleId}/render/image", produces = org.springframework.http.MediaType.IMAGE_PNG_VALUE)
    public org.springframework.http.ResponseEntity<byte[]> bundleRenderImage(@PathVariable String bundleId) {
        return org.springframework.http.ResponseEntity.ok()
            .cacheControl(org.springframework.http.CacheControl.noStore())
            .body(bundleRenders.image(bundleId));
    }

    @GetMapping("/product-bundles/{bundleId}/render")
    public Result<OfficeProductBundleDtos.RenderState> bundleRender(@PathVariable String bundleId) {
        return Result.ok(bundleRenders.get(bundleId));
    }

    @PutMapping("/product-bundles/{bundleId}/render")
    public Result<OfficeProductBundleDtos.RenderState> saveBundleRender(
        @PathVariable String bundleId, @RequestBody OfficeProductBundleDtos.RenderSave render) {
        return Result.ok(bundleRenders.create(bundleId, render));
    }

    @DeleteMapping("/product-bundles/{bundleId}/render")
    public Result<OfficeProductBundleDtos.RenderState> clearBundleRender(@PathVariable String bundleId) {
        return Result.ok(bundleRenders.clear(bundleId));
    }

    @DeleteMapping("/product-bundles/{bundleId}")
    public Result<Void> deleteBundle(@PathVariable String bundleId, @RequestParam int revision) {
        bundles.delete(bundleId, revision);
        return Result.ok(null);
    }

    public record SaveBundleFavoriteFoldersRequest(List<String> folderIds) {}
}
