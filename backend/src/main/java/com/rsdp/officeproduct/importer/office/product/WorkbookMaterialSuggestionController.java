package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.Result;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
public class WorkbookMaterialSuggestionController {
    private final WorkbookMaterialSuggestionService suggestions;

    @PostMapping("/api/v1/office/local-products/excel-product-material-suggestion")
    public Result<WorkbookMaterialSuggestionService.Suggestion> suggest(
            @RequestBody WorkbookMaterialSuggestionService.Request request) {
        return Result.ok(suggestions.suggest(request));
    }
}
