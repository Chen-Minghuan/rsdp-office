package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BiFunction;

public final class ProposalCsvBuilder {

    private static final String HEADER = "空间区域,演示商品ID,商品名称,规格,数量,参考单价,参考小计\r\n";

    public record Snapshot(String productId, String rspuId) {}
    public record Row(String productId, String name, String variant, int qty, BigDecimal price, BigDecimal subtotal) {}
    public record Group(String zoneName, List<Row> rows, BigDecimal subtotal) {}
    public record Preview(List<Group> groups, BigDecimal total) {}

    private ProposalCsvBuilder() {
    }

    public static List<OfficeProductDto> resolveProducts(List<CartItemDto> cart, List<OfficeProductDto> directory,
                                                          Map<String, Snapshot> snapshots,
                                                          BiFunction<String, String, OfficeProductDto> currentVariant) {
        List<OfficeProductDto> resolved = new ArrayList<>(directory);
        Set<String> ids = new HashSet<>();
        directory.forEach(product -> ids.add(product.getId()));
        for (CartItemDto item : cart) {
            String productId = item.getProductId();
            if (productId == null || productId.isBlank() || !ids.add(productId)) continue;
            Snapshot snapshot = snapshots.get(productId);
            if (snapshot == null || snapshot.rspuId() == null || snapshot.rspuId().isBlank()) continue;
            OfficeProductDto current = currentVariant.apply(snapshot.rspuId(), productId);
            if (current != null) resolved.add(current);
        }
        return resolved;
    }

    public static Preview preview(List<CartItemDto> cart, List<OfficeProductDto> products) {
        Map<String, OfficeProductDto> productsById = new LinkedHashMap<>();
        for (OfficeProductDto product : products) productsById.put(product.getId(), product);

        Map<String, SpaceRows> spaces = new LinkedHashMap<>();
        for (CartItemDto item : cart) {
            String zoneKey = hasText(item.getZoneId()) ? item.getZoneId() : item.getZoneName();
            SpaceRows space = spaces.computeIfAbsent(zoneKey == null ? "" : zoneKey,
                key -> new SpaceRows(item.getZoneName()));
            String productId = item.getProductId();
            RowAggregate row = space.rows.computeIfAbsent(productId == null ? "" : productId,
                key -> new RowAggregate(productId, productsById.get(productId)));
            row.qty += item.getQty() == null ? 0 : item.getQty();
        }

        List<Group> groups = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (SpaceRows space : spaces.values()) {
            List<Row> rows = new ArrayList<>();
            BigDecimal spaceTotal = BigDecimal.ZERO;
            for (RowAggregate source : space.rows.values()) {
                BigDecimal price = pricedUnit(source.product);
                BigDecimal subtotal = price == null ? null : price.multiply(BigDecimal.valueOf(source.qty));
                rows.add(new Row(source.productId,
                    source.product == null ? null : source.product.getName(),
                    source.product == null ? null : source.product.getVariant(),
                    source.qty, price, subtotal));
                if (subtotal != null) spaceTotal = spaceTotal.add(subtotal);
            }
            groups.add(new Group(space.name, rows, spaceTotal));
            total = total.add(spaceTotal);
        }
        return new Preview(groups, total);
    }

    public static String build(List<CartItemDto> cart, List<OfficeProductDto> products) {
        return build(preview(cart, products));
    }

    public static String build(Preview preview) {
        StringBuilder csv = new StringBuilder("\uFEFF").append(HEADER);
        for (Group group : preview.groups()) {
            boolean firstRow = true;
            for (Row row : group.rows()) {
                csv.append(quote(firstRow ? group.zoneName() : "")).append(',');
                csv.append(quote(row.productId())).append(',');
                csv.append(quote(row.name())).append(',');
                csv.append(quote(row.variant())).append(',');
                csv.append(row.qty()).append(',');
                csv.append(row.price() == null ? "" : row.price().toPlainString()).append(',');
                csv.append(row.subtotal() == null ? "" : row.subtotal().toPlainString()).append("\r\n");
                firstRow = false;
            }
            csv.append(quote((group.zoneName() == null ? "" : group.zoneName()) + "合计"));
            emptyFields(csv, 5);
            csv.append(',').append(group.subtotal().toPlainString()).append("\r\n");
        }
        csv.append(quote("商品合计"));
        emptyFields(csv, 5);
        csv.append(',').append(preview.total().toPlainString()).append("\r\n");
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
        private final Map<String, RowAggregate> rows = new LinkedHashMap<>();

        private SpaceRows(String name) {
            this.name = name;
        }
    }

    private static final class RowAggregate {
        private final String productId;
        private final OfficeProductDto product;
        private int qty;

        private RowAggregate(String productId, OfficeProductDto product) {
            this.productId = productId;
            this.product = product;
        }
    }
}
