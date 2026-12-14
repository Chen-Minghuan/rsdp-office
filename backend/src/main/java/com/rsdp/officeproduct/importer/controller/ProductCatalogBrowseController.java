package com.rsdp.officeproduct.importer.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.dto.request.CatalogProductPageRequest;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService;
import com.rsdp.officeproduct.importer.service.ProductCatalogBrowseService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/v1/products/browse")
@RequiredArgsConstructor
public class ProductCatalogBrowseController {
    private final ProductCatalogBrowseService products;

    @GetMapping
    public Result<ProductCatalogBrowseService.Page> page(@RequestParam(defaultValue = "1") int page,
                                                        @RequestParam(defaultValue = "20") int size,
                                                        @RequestParam(defaultValue = "") String search,
                                                        @RequestParam(defaultValue = "") String category,
                                                        @RequestParam(defaultValue = "") String color,
                                                        @RequestParam(defaultValue = "") String searchId,
                                                        @ModelAttribute CatalogProductPageRequest advanced) {
        return Result.ok(products.page(page, size, search, category, color, advanced, searchId));
    }

    @PostMapping(value = "/search", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<CatalogSmartSearchService.Search> startSearch(@RequestParam(required = false) String description,
                                                               @RequestParam(required = false) MultipartFile image,
                                                               @RequestParam(defaultValue = "shared") String scope) {
        return Result.ok(products.startSearch(description, image, scope));
    }

    @GetMapping("/facets")
    public Result<ProductCatalogBrowseService.Facets> facets(@RequestParam(defaultValue = "") String search) {
        return Result.ok(products.facets(search));
    }

    @GetMapping("/suggestions")
    public Result<List<String>> suggestions(@RequestParam(defaultValue = "") String search,
                                            @RequestParam(defaultValue = "") String category,
                                            @RequestParam(defaultValue = "") String color,
                                            @RequestParam(defaultValue = "8") int limit,
                                            @RequestParam(defaultValue = "false") boolean includeShared) {
        return Result.ok(products.suggestions(search, category, color, limit, includeShared));
    }
}
