package com.rsdp.officeproduct.importer.service;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class ProductFilterSupportTest {
    @Test
    void derivesApprovedTaxonomyWithoutGuessing() {
        var source = new ProductFilterSupport.Source("B", "1.4米双人位", "蜜芽胡桃+雅士白+灯带", "", List.of());
        var row = ProductFilterSupport.attributes(source);
        assertEquals("UNCLASSIFIED", row.productType());
        assertEquals("UNSPECIFIED", row.spaceType());
        assertEquals(Set.of("蜜芽胡桃", "雅士白"), row.colorNames());
        assertEquals("UNSPECIFIED", row.storageType());
    }

    @Test
    void appliesStoragePriorityAndMultiLabels() {
        var source = new ProductFilterSupport.Source("B", "1.6米主管台", "纳柯", "支撑柜带抽屉，钢脚", List.of());
        var row = ProductFilterSupport.attributes(source);
        assertEquals("MANAGER", row.spaceType());
        assertEquals("DESK", row.productType());
        assertEquals("SUPPORT_CABINET", row.storageType());
        assertEquals(Set.of("STEEL", "SUPPORT_CABINET"), row.legTypes());
    }

    @Test
    void requiresMaterialAndWidthOnTheSameVariant() {
        var variants = List.of(
            new ProductFilterSupport.Source.Variant("PB", new BigDecimal("1200")),
            new ProductFilterSupport.Source.Variant("WO", new BigDecimal("1400")));
        var row = new ProductFilterSupport.Attributes("B", "STAFF", "DESK", Set.of(), Set.of(), "UNSPECIFIED",
            Set.of("R1000_1200", "R1200_1600"), variants, Set.of(), Set.of());
        var matching = new ProductFilter(List.of(), List.of(), List.of(), List.of("PB"), List.of(), List.of("R1000_1200"), List.of(), List.of(), List.of());
        var wrongPair = new ProductFilter(List.of(), List.of(), List.of(), List.of("PB"), List.of(), List.of("R1200_1600"), List.of(), List.of(), List.of());
        assertTrue(row.matches(matching));
        assertFalse(row.matches(wrongPair));
    }

    @Test
    void classifiesWorkstationsOnlyWithAnExplicitDeskKeyword() {
        assertEquals("DESK", ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "单人位职员台", "", "", List.of())).productType());
        assertEquals("UNCLASSIFIED", ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "1.4米双人位", "", "", List.of())).productType());
    }

    @Test
    void prefersTheSpecificLongSideCabinetOverGenericSideCabinet() {
        var row = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "2.4米高管台", "", "长副柜，副柜", List.of()));
        assertEquals("LONG_SIDE_CABINET", row.storageType());
    }

    @Test
    void rejectsAWidthFilterWhenTheVariantWidthIsUnknown() {
        var row = new ProductFilterSupport.Attributes("B", "STAFF", "DESK", Set.of(), Set.of(), "UNSPECIFIED",
            Set.of("UNSPECIFIED"), List.of(new ProductFilterSupport.Source.Variant("PB", null)), Set.of(), Set.of());
        var widthOnly = new ProductFilter(List.of(), List.of(), List.of(), List.of(), List.of(), List.of("R1000_1200"), List.of(), List.of(), List.of());
        var unspecified = new ProductFilter(List.of(), List.of(), List.of(), List.of(), List.of(), List.of("UNSPECIFIED"), List.of(), List.of(), List.of());
        var noFilters = new ProductFilter(List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
        assertFalse(row.matches(widthOnly));
        assertTrue(row.matches(unspecified));
        assertTrue(row.matches(noFilters));
    }

    @Test
    void assignsWidthRangesWithUpperInclusiveBoundaries() {
        assertEquals("LE_1000", ProductFilterSupport.widthRangeCode(new BigDecimal("400")));
        assertEquals("LE_1000", ProductFilterSupport.widthRangeCode(new BigDecimal("1000")));
        assertEquals("R1000_1200", ProductFilterSupport.widthRangeCode(new BigDecimal("1001")));
        assertEquals("R1000_1200", ProductFilterSupport.widthRangeCode(new BigDecimal("1200")));
        assertEquals("R1200_1600", ProductFilterSupport.widthRangeCode(new BigDecimal("1201")));
        assertEquals("R1200_1600", ProductFilterSupport.widthRangeCode(new BigDecimal("1600")));
        assertEquals("R1600_2000", ProductFilterSupport.widthRangeCode(new BigDecimal("1800")));
        assertEquals("R2000_2400", ProductFilterSupport.widthRangeCode(new BigDecimal("2312")));
        assertEquals("R2400_2800", ProductFilterSupport.widthRangeCode(new BigDecimal("2800")));
        assertEquals("GT_2800", ProductFilterSupport.widthRangeCode(new BigDecimal("2801")));
        assertEquals("GT_2800", ProductFilterSupport.widthRangeCode(new BigDecimal("4200")));
        assertEquals("UNSPECIFIED", ProductFilterSupport.widthRangeCode(null));
        var row = ProductFilterSupport.attributes(new ProductFilterSupport.Source("B", "1.4米职员台", "", "",
            List.of(new ProductFilterSupport.Source.Variant("PB", new BigDecimal("1400")))));
        assertEquals(Set.of("R1200_1600"), row.widthRanges());
        var noWidth = ProductFilterSupport.attributes(new ProductFilterSupport.Source("B", "职员台", "", "", List.of()));
        assertEquals(Set.of("UNSPECIFIED"), noWidth.widthRanges());
    }

    @Test
    void extendsSpaceTypesOnlyAfterOfficeSpaceRulesMiss() {
        assertEquals("STAFF", ProductFilterSupport.spaceType("客厅职员台"));
        assertEquals("PANTRY", ProductFilterSupport.spaceType("茶水柜"));
        assertEquals("LIVING", ProductFilterSupport.spaceType("客厅真皮三人沙发"));
        assertEquals("LIVING", ProductFilterSupport.spaceType("休闲懒人沙发"));
        assertEquals("DINING", ProductFilterSupport.spaceType("岩板餐桌"));
        assertEquals("STUDY", ProductFilterSupport.spaceType("胡桃实木书桌"));
        assertEquals("BEDROOM", ProductFilterSupport.spaceType("主卧软包双人床"));
        assertEquals("COMMERCIAL", ProductFilterSupport.spaceType("商业展示柜"));
        assertEquals("COMMERCIAL", ProductFilterSupport.spaceType("洽谈椅"));
        assertEquals("MEDICAL", ProductFilterSupport.spaceType("医用病床"));
        assertEquals("VILLA", ProductFilterSupport.spaceType("别墅豪宅沙发"));
        assertEquals("SPECIAL", ProductFilterSupport.spaceType("特殊功能储物架"));
        assertEquals("UNSPECIFIED", ProductFilterSupport.spaceType("1.4米双人位"));
    }

    @Test
    void derivesSpecificProductTypesBeforeCoarseCategories() {
        assertEquals("FILE_CABINET", ProductFilterSupport.productType("2米钢制文件柜"));
        assertEquals("COFFEE_TABLE", ProductFilterSupport.productType("客厅茶几"));
        assertEquals("COFFEE_TABLE", ProductFilterSupport.productType("沙发边几"));
        assertEquals("COUNTER", ProductFilterSupport.productType("实木台柜"));
        assertEquals("BED", ProductFilterSupport.productType("布艺沙发床"));
        assertEquals("BED", ProductFilterSupport.productType("1.8米双人床"));
        assertEquals("CABINET", ProductFilterSupport.productType("床头柜"));
        assertEquals("SOFA", ProductFilterSupport.productType("三人沙发"));
        assertEquals("CHAIR", ProductFilterSupport.productType("人体工学椅"));
        assertEquals("DESK", ProductFilterSupport.productType("1.4米职员台"));
        assertEquals("CABINET", ProductFilterSupport.productType("茶水柜"));
        assertEquals("UNCLASSIFIED", ProductFilterSupport.productType("1.2米双人位"));
    }

    @Test
    void derivesMaterialTagsWithoutMatchingBareLeatherCharacter() {
        assertEquals(Set.of("真皮"), ProductFilterSupport.derivedMaterials("头层真皮沙发"));
        assertFalse(ProductFilterSupport.derivedMaterials("仿皮餐椅").contains("真皮"));
        assertFalse(ProductFilterSupport.derivedMaterials("PU皮办公椅").contains("真皮"));
        assertEquals(Set.of("软包面料"), ProductFilterSupport.derivedMaterials("绒面软包椅"));
        assertEquals(Set.of("软包面料"), ProductFilterSupport.derivedMaterials("布艺休闲椅"));
        assertEquals(Set.of("实木木质"), ProductFilterSupport.derivedMaterials("胡桃原木书桌"));
        assertEquals(Set.of("玻璃展示"), ProductFilterSupport.derivedMaterials("玻璃边几"));
    }

    @Test
    void derivesFeaturesFromProductTypeAndKeywords() {
        var cabinet = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "文件柜", "", "", List.of()));
        assertEquals(Set.of("CABLE_HOLE"), cabinet.features());

        var desk = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "带穿线孔职员台", "", "", List.of()));
        assertEquals(Set.of("CABLE_HOLE", "TABLE_TOP"), desk.features());

        var sofa = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "模块转角沙发", "", "", List.of()));
        assertEquals(Set.of("UPHOLSTERED_SEAT", "NAP", "MODULAR"), sofa.features());

        var bed = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "折叠双人床", "", "", List.of()));
        assertEquals(Set.of("UPHOLSTERED_SEAT", "SPACE_SAVING", "FOLDABLE"), bed.features());
        assertFalse(bed.features().contains("NAP"));

        var chair = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "带扶手休闲单椅", "", "", List.of()));
        assertTrue(chair.features().containsAll(Set.of("LEISURE", "TUCK_UNDER_DESK")));

        var teaTable = ProductFilterSupport.attributes(
            new ProductFilterSupport.Source("B", "玻璃茶几", "", "", List.of()));
        assertEquals(Set.of("TABLE_TOP"), teaTable.features());
    }

    @Test
    void matchesDerivedMaterialsAgainstUnionOfVariantAndDerivedTags() {
        var source = new ProductFilterSupport.Source("B", "真皮沙发", "", "",
            List.of(new ProductFilterSupport.Source.Variant("头层牛皮", new BigDecimal("2200"))));
        var attributes = ProductFilterSupport.attributes(source);

        var byDerived = new ProductFilter(List.of(), List.of(), List.of(), List.of("真皮"), List.of(),
            List.of(), List.of(), List.of(), List.of());
        var byMaterialText = new ProductFilter(List.of(), List.of(), List.of(), List.of("头层牛皮"), List.of(),
            List.of(), List.of(), List.of(), List.of());
        var byDerivedWithWidth = new ProductFilter(List.of(), List.of(), List.of(), List.of("真皮"), List.of(),
            List.of("R2000_2400"), List.of(), List.of(), List.of());
        var byDerivedWrongWidth = new ProductFilter(List.of(), List.of(), List.of(), List.of("真皮"), List.of(),
            List.of("LE_1000"), List.of(), List.of(), List.of());

        assertTrue(attributes.matches(byDerived));
        assertTrue(attributes.matches(byMaterialText));
        assertTrue(attributes.matches(byDerivedWithWidth));
        assertFalse(attributes.matches(byDerivedWrongWidth));
    }
}
