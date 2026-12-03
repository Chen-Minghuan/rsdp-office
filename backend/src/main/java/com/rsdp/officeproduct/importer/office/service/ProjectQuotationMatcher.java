package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.QuotationFeeDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotation;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotationLine;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * 比对服务端重算的报价草稿与已确认报价快照。
 * 比较报价头和明细快照；金额使用 compareTo，避免数据库 scale 差异造成误判。
 */
final class ProjectQuotationMatcher {

    private ProjectQuotationMatcher() {
    }

    static boolean matches(ProjectQuotationDraftBuilder.Draft draft,
                           OfficeQuotation stored,
                           List<OfficeQuotationLine> storedRows,
                           List<QuotationFeeDto> storedFees) {
        if (draft == null || stored == null || storedRows == null || storedFees == null) {
            return false;
        }
        OfficeQuotation expected = draft.quotation();
        if (!"CONFIRMED".equals(stored.getStatus())
            || !Objects.equals(expected.getProjectId(), stored.getProjectId())
            || !sameText(expected.getProjectName(), stored.getProjectName())) {
            return false;
        }
        if (!Objects.equals(expected.getPricingMode(), stored.getPricingMode())) {
            return false;
        }
        if (!sameDecimal(expected.getPricingValue(), stored.getPricingValue())) {
            return false;
        }
        if (!sameDecimal(expected.getTotalAmount(), stored.getTotalAmount())) {
            return false;
        }
        if (!sameFees(draft.fees(), storedFees)) {
            return false;
        }
        if (draft.rows().size() != storedRows.size()) {
            return false;
        }
        for (int index = 0; index < draft.rows().size(); index++) {
            if (!sameLine(draft.rows().get(index), storedRows.get(index))) {
                return false;
            }
        }
        return true;
    }

    /** 方案确认来源按映射语义比较，JSON 键顺序不影响结果。 */
    static boolean sameSources(Map<String, String> expected, Map<String, String> stored) {
        return Objects.equals(expected == null ? Map.of() : expected, stored == null ? Map.of() : stored);
    }

    private static boolean sameFees(List<QuotationFeeDto> expected, List<QuotationFeeDto> stored) {
        if (expected == null || stored == null) {
            return expected == stored;
        }
        if (expected.size() != stored.size()) {
            return false;
        }
        for (int index = 0; index < expected.size(); index++) {
            QuotationFeeDto left = expected.get(index);
            QuotationFeeDto right = stored.get(index);
            if (left == null || right == null) {
                if (left != right) {
                    return false;
                }
                continue;
            }
            if (!sameText(left.getName(), right.getName())
                || !sameDecimal(left.getAmount(), right.getAmount())) {
                return false;
            }
        }
        return true;
    }

    private static boolean sameLine(OfficeQuotationLine expected, OfficeQuotationLine stored) {
        if (expected == null || stored == null) {
            return expected == stored;
        }
        return Objects.equals(expected.getFloorId(), stored.getFloorId())
            && Objects.equals(expected.getLineNo(), stored.getLineNo())
            && sameText(expected.getFloorName(), stored.getFloorName())
            && Objects.equals(expected.getZoneId(), stored.getZoneId())
            && sameText(expected.getZoneName(), stored.getZoneName())
            && Objects.equals(expected.getProductId(), stored.getProductId())
            && sameText(expected.getRspuId(), stored.getRspuId())
            && sameText(expected.getProductName(), stored.getProductName())
            && sameText(expected.getVariant(), stored.getVariant())
            && sameText(expected.getImageUrl(), stored.getImageUrl())
            && Objects.equals(expected.getQty(), stored.getQty())
            && sameDecimal(expected.getFactoryPrice(), stored.getFactoryPrice())
            && sameDecimal(expected.getUnitPrice(), stored.getUnitPrice())
            && sameDecimal(subtotal(expected), subtotal(stored))
            && sameText(expected.getIssue(), stored.getIssue());
    }

    private static BigDecimal subtotal(OfficeQuotationLine line) {
        if (line.getUnitPrice() == null || line.getQty() == null) {
            return null;
        }
        return QuotationPricing.subtotal(line.getUnitPrice(), line.getQty());
    }

    private static boolean sameDecimal(BigDecimal left, BigDecimal right) {
        if (left == null || right == null) {
            return left == right;
        }
        return left.compareTo(right) == 0;
    }

    /** 名称类字段允许 null 与空白等价；非空文本必须完全一致。 */
    private static boolean sameText(String left, String right) {
        if (left == null || left.isBlank()) {
            return right == null || right.isBlank();
        }
        return left.equals(right);
    }
}
