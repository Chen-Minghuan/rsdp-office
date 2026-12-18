package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class DecisionCardAnswerValidatorTest {

    @Test
    void deliveryLe10FillsPrototypeDefaultsForMissingFollowUp() {
        Map<String, Object> value = DecisionCardAnswerValidator.normalize("delivery", Map.of("tier", "LE_10"));

        assertEquals("LE_10", value.get("tier"));
        assertEquals("WORKSTATION_ONLY_10", value.get("urgentSplitMode"));
        assertEquals(List.of("open_office"), value.get("urgentZones"));
    }

    @Test
    void deliveryUnknownDefaultsToSkipStage() {
        Map<String, Object> value = DecisionCardAnswerValidator.normalize("delivery", Map.of("tier", "UNKNOWN"));

        assertEquals("UNKNOWN", value.get("tier"));
        assertEquals("SKIP", value.get("progressStage"));
    }

    @Test
    void deliveryCustomSplitKeepsValidUrgentZonesOnly() {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("tier", "LE_10");
        raw.put("urgentSplitMode", "CUSTOM_10");
        raw.put("urgentZones", List.of("reception", "unknown-room", "reception", "boardroom"));

        Map<String, Object> value = DecisionCardAnswerValidator.normalize("delivery", raw);

        assertEquals("CUSTOM_10", value.get("urgentSplitMode"));
        assertEquals(List.of("reception", "boardroom"), value.get("urgentZones"));
    }

    @Test
    void qualitySplitDefaultsHighZonesAndUpgradeFlag() {
        Map<String, Object> value = DecisionCardAnswerValidator.normalize("quality", Map.of("mode", "SPLIT"));

        assertEquals("SPLIT", value.get("mode"));
        assertEquals(List.of("reception", "executive", "boardroom"), value.get("highZones"));
        assertEquals(false, value.get("upgradeToS"));
    }

    @Test
    void budgetCustomNormalizesPositiveNumberAndRejectsInvalidAmount() {
        Map<String, Object> value = DecisionCardAnswerValidator.normalize("budget",
            Map.of("tier", "CUSTOM", "customWan", " 80 "));

        assertEquals("CUSTOM", value.get("tier"));
        assertEquals("80", value.get("customWan"));

        BusinessException error = assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("budget", Map.of("tier", "CUSTOM", "customWan", "0")));
        assertTrue(error.getMessage().contains("预算"));
    }

    @Test
    void layoutCompactAndCreativeFillDefaults() {
        Map<String, Object> compact = DecisionCardAnswerValidator.normalize("layout", Map.of("pattern", "COMPACT_120"));
        assertEquals("COMPACT_120", compact.get("pattern"));
        assertEquals("COMFORT_AISLE", compact.get("compactPref"));
        assertEquals("", compact.get("targetSeats"));

        Map<String, Object> creative = DecisionCardAnswerValidator.normalize("layout", Map.of("pattern", "CREATIVE_Y120"));
        assertEquals("CREATIVE_Y120", creative.get("pattern"));
        assertEquals("STRICT_SAME", creative.get("ySameFactory"));
    }

    @Test
    void redlinesNoneExplicitClearsOtherSelections() {
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("bidding", true);
        raw.put("noneExplicit", true);
        raw.put("biddingTags", List.of("FLAME_RETARDANT"));

        Map<String, Object> value = DecisionCardAnswerValidator.normalize("redlines", raw);

        assertEquals(false, value.get("bidding"));
        assertEquals(true, value.get("noneExplicit"));
        assertEquals("KNOCKDOWN_FIRST", value.get("elevatorDepth"));
        assertEquals("PRIVATE_PLUS_PUBLIC", value.get("catalogScope"));
    }

    @Test
    void explicitEmptySelectionsAreRejectedInsteadOfDefaulted() {
        BusinessException urgentZones = assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("delivery", Map.of(
                "tier", "LE_10", "urgentSplitMode", "CUSTOM_10", "urgentZones", List.of())));
        assertTrue(urgentZones.getMessage().contains("急用空间"));
        assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("delivery", Map.of(
                "tier", "LE_10", "urgentSplitMode", "CUSTOM_10", "urgentZones", List.of("unknown-room"))));
        assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("quality", Map.of("mode", "SPLIT", "highZones", List.of())));
        assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("redlines", Map.of("bidding", true, "biddingTags", List.of())));
    }

    @Test
    void redlinesRejectsEmptySelectionAndUnknownCodes() {
        assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("redlines", Map.of()));
        assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("style", Map.of("tone", "UNKNOWN_STYLE")));
        assertThrows(BusinessException.class,
            () -> DecisionCardAnswerValidator.normalize("delivery", Map.of("tier", "NEXT_WEEK")));
    }

    @Test
    void unresolvedExtractionDetectsUnknownPrimaryChoices() {
        assertTrue(DecisionCardAnswerValidator.isUnresolvedExtraction("delivery", Map.of("tier", "UNKNOWN")));
        assertTrue(DecisionCardAnswerValidator.isUnresolvedExtraction("quality", Map.of("mode", "UNKNOWN")));
        assertTrue(DecisionCardAnswerValidator.isUnresolvedExtraction("budget", Map.of("tier", "UNKNOWN")));
        assertTrue(DecisionCardAnswerValidator.isUnresolvedExtraction("layout", Map.of("pattern", "UNKNOWN")));
        assertTrue(DecisionCardAnswerValidator.isUnresolvedExtraction("style", Map.of("tone", "UNKNOWN")));
        assertFalse(DecisionCardAnswerValidator.isUnresolvedExtraction("delivery", Map.of("tier", "30_45")));
        assertFalse(DecisionCardAnswerValidator.isUnresolvedExtraction("redlines", Map.of("noneExplicit", true)));
    }

    @Test
    void explicitNoRestrictionStatementDetection() {
        assertTrue(DecisionCardAnswerValidator.hasExplicitNoRestrictionStatement("暂无其他特殊限制。"));
        assertTrue(DecisionCardAnswerValidator.hasExplicitNoRestrictionStatement("本项目没有特殊要求"));
        assertFalse(DecisionCardAnswerValidator.hasExplicitNoRestrictionStatement("全部区域统一按务实耐用的 B 级品质配置。"));
        assertFalse(DecisionCardAnswerValidator.hasExplicitNoRestrictionStatement(""));
    }

    @Test
    void validatesSourceAndCategory() {
        assertTrue(DecisionCardAnswerValidator.isValidSource("ai"));
        assertTrue(DecisionCardAnswerValidator.isValidSource("confirmed"));
        assertTrue(DecisionCardAnswerValidator.isValidSource("default"));
        assertFalse(DecisionCardAnswerValidator.isValidSource("manual"));
        assertTrue(DecisionCardAnswerValidator.isCategory("redlines"));
        assertFalse(DecisionCardAnswerValidator.isCategory("unknown"));
    }
}
