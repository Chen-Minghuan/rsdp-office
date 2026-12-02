package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.QuotationFeeDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotation;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotationLine;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 报价草稿与已确认快照的可见字段比对。 */
class ProjectQuotationMatcherTest {

    @Test
    void matchesIdenticalVisibleData() {
        Scenario scenario = scenario();

        assertTrue(ProjectQuotationMatcher.matches(
            scenario.draft(), scenario.stored(), scenario.storedRows(), scenario.storedFees()));
    }

    @Test
    void matchesWhenDecimalScaleDiffers() {
        Scenario scenario = scenario();
        scenario.stored().setPricingValue(new BigDecimal("1.2500"));
        scenario.storedRows().getFirst().setFactoryPrice(new BigDecimal("194.00"));
        scenario.storedRows().getFirst().setUnitPrice(new BigDecimal("300.00"));

        assertTrue(ProjectQuotationMatcher.matches(
            scenario.draft(), scenario.stored(), scenario.storedRows(), scenario.storedFees()));
    }

    @Test
    void matchesPreciseCoefficientAfterPersistedScale() {
        Scenario scenario = scenario();
        // 落库 numeric(12,4) 回读为 1.2346；草稿 pricingValue 经 QuotationPricing 统一规范化后口径一致。
        scenario.draft().quotation().setPricingValue(QuotationPricing.of("COEFFICIENT", new BigDecimal("1.23456"), false).value());
        scenario.stored().setPricingValue(new BigDecimal("1.2346"));

        assertTrue(ProjectQuotationMatcher.matches(
            scenario.draft(), scenario.stored(), scenario.storedRows(), scenario.storedFees()));
    }

    @Test
    void pricingNormalizesToPersistedScale() {
        // 与 office_quotation.pricing_value numeric(12,4) 对齐：试算、落库、匹配统一 4 位小数。
        assertEquals(0, new BigDecimal("1.2346").compareTo(
            QuotationPricing.of("COEFFICIENT", new BigDecimal("1.23456"), false).value()));
        assertEquals(0, new BigDecimal("0.1235").compareTo(
            QuotationPricing.of("MARGIN", new BigDecimal("0.123456"), false).value()));
        assertEquals(0, new BigDecimal("1.25").compareTo(
            QuotationPricing.of("COEFFICIENT", new BigDecimal("1.25"), false).value()));
    }

    @Test
    void ignoresFieldsNotShownInDialog() {
        Scenario scenario = scenario();
        OfficeQuotation stored = scenario.stored();
        stored.setQuotationId("QT-OTHER");
        stored.setStatus("CONFIRMED");
        stored.setRevision(9);
        stored.setCreatedBy("OTHER");
        stored.setCreatedAt(LocalDateTime.of(2020, 1, 1, 0, 0));
        stored.setSupersededAt(LocalDateTime.now());
        OfficeQuotationLine line = scenario.storedRows().getFirst();
        line.setQuotationId("QT-OTHER");

        assertTrue(ProjectQuotationMatcher.matches(
            scenario.draft(), stored, scenario.storedRows(), scenario.storedFees()));
    }

    @Test
    void requiresConfirmedRecordAndCompleteProductSnapshot() {
        Scenario scenario = scenario();
        scenario.stored().setStatus("SUPERSEDED");
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.storedRows().getFirst().setImageUrl("/different.png");
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.storedRows().getFirst().setRspuId("RSPU-OTHER");
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.stored().setTotalAmount(new BigDecimal("999.00"));
        assertFalse(matches(scenario));
    }

    @Test
    void rejectsHeaderDifferences() {
        Scenario scenario = scenario();
        scenario.stored().setProjectName("另一个项目");
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.stored().setPricingMode("MARGIN");
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.stored().setPricingValue(new BigDecimal("1.3"));
        assertFalse(matches(scenario));
    }

    @Test
    void rejectsFeeDifferences() {
        Scenario scenario = scenario();
        scenario.storedFees().getFirst().setAmount(new BigDecimal("100.01"));
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.storedFees().getFirst().setName("其他费用");
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.storedFees().add(fee("加急费", "10"));
        assertFalse(matches(scenario));
    }

    @Test
    void rejectsFeeOrderDifference() {
        Scenario scenario = scenario();
        scenario.draft().fees().add(fee("加急费", "10"));
        scenario.storedFees().add(0, fee("加急费", "10"));

        assertFalse(matches(scenario));
    }

    @Test
    void rejectsLineDifferences() {
        assertFalse(lineMismatch(line -> line.setFloorId("FLOOR-2")));
        assertFalse(lineMismatch(line -> line.setFloorName("2F")));
        assertFalse(lineMismatch(line -> line.setZoneId("Z2")));
        assertFalse(lineMismatch(line -> line.setZoneName("会议室")));
        assertFalse(lineMismatch(line -> line.setProductId("V-OTHER")));
        assertFalse(lineMismatch(line -> line.setProductName("其他商品")));
        assertFalse(lineMismatch(line -> line.setVariant("其他规格")));
        assertFalse(lineMismatch(line -> line.setQty(3)));
        assertFalse(lineMismatch(line -> line.setFactoryPrice(new BigDecimal("195"))));
        assertFalse(lineMismatch(line -> line.setUnitPrice(new BigDecimal("301"))));
        assertFalse(lineMismatch(line -> line.setIssue("缺少出厂价")));
    }

    @Test
    void rejectsLineOrderAndCountDifferences() {
        Scenario scenario = scenario();
        scenario.draft().rows().add(line("V-CHAIR", "会议椅", 1, "120"));
        scenario.storedRows().add(0, line("V-CHAIR", "会议椅", 1, "120"));
        assertFalse(matches(scenario));

        scenario = scenario();
        scenario.storedRows().add(line("V-CHAIR", "会议椅", 1, "120"));
        assertFalse(matches(scenario));
    }

    @Test
    void treatsNullAndBlankNamesAsEqualButNotIdentifiers() {
        Scenario scenario = scenario();
        scenario.draft().rows().getFirst().setZoneName(null);
        scenario.storedRows().getFirst().setZoneName(" ");
        scenario.draft().rows().getFirst().setVariant(null);
        scenario.storedRows().getFirst().setVariant(null);
        scenario.draft().rows().getFirst().setIssue(null);
        scenario.storedRows().getFirst().setIssue(" ");
        assertTrue(matches(scenario));

        scenario = scenario();
        scenario.storedRows().getFirst().setZoneId("");
        assertFalse(matches(scenario));
    }

    @Test
    void comparesProposalSourcesByMapContent() {
        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("FLOOR-1", "PROP-1");
        expected.put("FLOOR-2", "PROP-2");
        Map<String, String> stored = new LinkedHashMap<>();
        stored.put("FLOOR-2", "PROP-2");
        stored.put("FLOOR-1", "PROP-1");

        assertTrue(ProjectQuotationMatcher.sameSources(expected, stored));
        assertTrue(ProjectQuotationMatcher.sameSources(null, Map.of()));

        stored.put("FLOOR-1", "PROP-OLD");
        assertFalse(ProjectQuotationMatcher.sameSources(expected, stored));

        stored.put("FLOOR-1", "PROP-1");
        stored.put("FLOOR-3", "PROP-3");
        assertFalse(ProjectQuotationMatcher.sameSources(expected, stored));
    }

    private boolean matches(Scenario scenario) {
        return ProjectQuotationMatcher.matches(
            scenario.draft(), scenario.stored(), scenario.storedRows(), scenario.storedFees());
    }

    private boolean lineMismatch(java.util.function.Consumer<OfficeQuotationLine> mutation) {
        Scenario scenario = scenario();
        mutation.accept(scenario.storedRows().getFirst());
        return matches(scenario);
    }

    private Scenario scenario() {
        OfficeQuotation expectedHeader = quotation("报价测试项目", "COEFFICIENT", "1.25");
        List<OfficeQuotationLine> expectedRows = new java.util.ArrayList<>(List.of(line("V-DESK", "办公桌", 2, "300")));
        List<QuotationFeeDto> expectedFees = new java.util.ArrayList<>(List.of(fee("服务费", "100")));
        OfficeQuotation storedHeader = quotation("报价测试项目", "COEFFICIENT", "1.25");
        List<OfficeQuotationLine> storedRows = new java.util.ArrayList<>(List.of(line("V-DESK", "办公桌", 2, "300")));
        List<QuotationFeeDto> storedFees = new java.util.ArrayList<>(List.of(fee("服务费", "100")));
        return new Scenario(
            new ProjectQuotationDraftBuilder.Draft(expectedHeader, expectedRows, expectedFees),
            storedHeader, storedRows, storedFees);
    }

    private OfficeQuotation quotation(String projectName, String mode, String value) {
        OfficeQuotation quotation = new OfficeQuotation();
        quotation.setProjectName(projectName);
        quotation.setStatus("CONFIRMED");
        quotation.setPricingMode(mode);
        quotation.setPricingValue(new BigDecimal(value));
        return quotation;
    }

    private OfficeQuotationLine line(String productId, String productName, int qty, String unitPrice) {
        OfficeQuotationLine line = new OfficeQuotationLine();
        line.setFloorId("FLOOR-1");
        line.setFloorName("1F");
        line.setZoneId("Z1");
        line.setZoneName("开放办公区");
        line.setProductId(productId);
        line.setProductName(productName);
        line.setVariant("标准款");
        line.setQty(qty);
        line.setFactoryPrice(new BigDecimal("194"));
        line.setUnitPrice(new BigDecimal(unitPrice));
        return line;
    }

    private QuotationFeeDto fee(String name, String amount) {
        QuotationFeeDto fee = new QuotationFeeDto();
        fee.setName(name);
        fee.setAmount(new BigDecimal(amount));
        return fee;
    }

    private record Scenario(ProjectQuotationDraftBuilder.Draft draft,
                            OfficeQuotation stored,
                            List<OfficeQuotationLine> storedRows,
                            List<QuotationFeeDto> storedFees) {
    }
}
