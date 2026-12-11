package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.function.BiFunction;

import static org.junit.jupiter.api.Assertions.*;

class ProposalCsvBuilderTest {

    @Test
    void resolvesReferencedProductMissingFromBatchDirectoryAndUsesItForPreviewAndCsv() {
        OfficeProductDto desk = product("P-1", "工位桌", "1200x600", "500");
        CartItemDto deskLine = cartLine("P-1", "开放办公区", 1);
        CartItemDto missingLine = cartLine("P-2", "开放办公区", 1);
        OfficeProductDto resolved = product("P-2", "职员台", "1600x800", "3230");
        BiFunction<String, String, OfficeProductDto> currentVariant = (rspuId, variantId) ->
            "RSPU-2".equals(rspuId) && "P-2".equals(variantId) ? resolved : null;

        var products = ProposalCsvBuilder.resolveProducts(
            List.of(deskLine, missingLine),
            List.of(desk),
            Map.of("P-2", new ProposalCsvBuilder.Snapshot("P-2", "RSPU-2")),
            currentVariant
        );

        assertEquals(List.of("P-1", "P-2"), products.stream().map(OfficeProductDto::getId).toList());
        var preview = ProposalCsvBuilder.preview(List.of(deskLine, missingLine), products);
        assertEquals(1, preview.groups().size());
        assertEquals(new BigDecimal("3730"), preview.total());
        var missingRow = preview.groups().getFirst().rows().stream()
            .filter(row -> "P-2".equals(row.productId())).findFirst().orElseThrow();
        assertEquals("职员台", missingRow.name());
        assertEquals("1600x800", missingRow.variant());
        assertEquals(new BigDecimal("3230"), missingRow.price());
        assertEquals(new BigDecimal("3230"), missingRow.subtotal());

        String csv = ProposalCsvBuilder.build(List.of(deskLine, missingLine), products);
        assertTrue(csv.contains("\"\",\"P-2\",\"职员台\",\"1600x800\",1,3230,3230\r\n"));
        assertTrue(csv.contains("\"开放办公区合计\",\"\",\"\",\"\",\"\",\"\",3730\r\n"));
        assertTrue(csv.contains("\"商品合计\",\"\",\"\",\"\",\"\",\"\",3730\r\n"));
    }

    private static CartItemDto cartLine(String productId, String zoneName, int qty) {
        CartItemDto item = new CartItemDto();
        item.setProductId(productId);
        item.setZoneName(zoneName);
        item.setQty(qty);
        return item;
    }

    private static OfficeProductDto product(String id, String name, String variant, String price) {
        OfficeProductDto product = new OfficeProductDto();
        product.setId(id);
        product.setName(name);
        product.setVariant(variant);
        product.setPrice(new BigDecimal(price));
        return product;
    }
}
