package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class ProposalCsvBuilder {

    private static final String HEADER = "空间区域,演示商品ID,商品名称,规格,数量,参考单价,参考小计\r\n";

    private ProposalCsvBuilder() {
    }

    public static String build(List<CartItemDto> cart, List<OfficeProductDto> products) {
        Map<String, OfficeProductDto> productsById = new LinkedHashMap<>();
        for (OfficeProductDto product : products) {
            productsById.put(product.getId(), product);
        }

        Map<String, SpaceRows> spaces = new LinkedHashMap<>();
        for (CartItemDto item : cart) {
            String zoneKey = hasText(item.getZoneId()) ? item.getZoneId() : item.getZoneName();
            SpaceRows space = spaces.computeIfAbsent(zoneKey == null ? "" : zoneKey,
                key -> new SpaceRows(item.getZoneName()));
            String productId = item.getProductId();
            Row row = space.rows.computeIfAbsent(productId == null ? "" : productId,
                key -> new Row(productId, productsById.get(productId)));
            row.qty += item.getQty() == null ? 0 : item.getQty();
        }

        StringBuilder csv = new StringBuilder("\uFEFF").append(HEADER);
        BigDecimal total = BigDecimal.ZERO;
        for (SpaceRows space : spaces.values()) {
            boolean firstRow = true;
            BigDecimal spaceTotal = BigDecimal.ZERO;
            for (Row row : space.rows.values()) {
                csv.append(quote(firstRow ? space.name : "")).append(',');
                csv.append(quote(row.productId)).append(',');
                csv.append(quote(row.product == null ? "" : row.product.getName())).append(',');
                csv.append(quote(row.product == null ? "" : row.product.getVariant())).append(',');
                csv.append(row.qty).append(',');
                BigDecimal price = pricedUnit(row.product);
                BigDecimal subtotal = price == null ? null : price.multiply(BigDecimal.valueOf(row.qty));
                csv.append(price == null ? "" : price.toPlainString()).append(',');
                csv.append(subtotal == null ? "" : subtotal.toPlainString()).append("\r\n");
                if (subtotal != null) spaceTotal = spaceTotal.add(subtotal);
                firstRow = false;
            }
            csv.append(quote((space.name == null ? "" : space.name) + "合计"));
            emptyFields(csv, 5);
            csv.append(',').append(spaceTotal.toPlainString()).append("\r\n");
            total = total.add(spaceTotal);
        }
        csv.append(quote("商品合计"));
        emptyFields(csv, 5);
        csv.append(',').append(total.toPlainString()).append("\r\n");
        return csv.toString();
    }

    private static BigDecimal pricedUnit(OfficeProductDto product) {
        if (product == null || product.getPrice() == null || product.getPrice().signum() <= 0) return null;
        return product.getPrice();
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static void emptyFields(StringBuilder csv, int count) {
        for (int index = 0; index < count; index++) {
            csv.append(",\"\"");
        }
    }

    private static String quote(String value) {
        return "\"" + (value == null ? "" : value.replace("\"", "\"\"")) + "\"";
    }

    private static final class SpaceRows {
        private final String name;
        private final Map<String, Row> rows = new LinkedHashMap<>();

        private SpaceRows(String name) {
            this.name = name;
        }
    }

    private static final class Row {
        private final String productId;
        private final OfficeProductDto product;
        private int qty;

        private Row(String productId, OfficeProductDto product) {
            this.productId = productId;
            this.product = product;
        }
    }
}
