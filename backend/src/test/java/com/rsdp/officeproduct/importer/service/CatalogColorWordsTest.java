package com.rsdp.officeproduct.importer.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CatalogColorWordsTest {

    @Test
    void splitsCompositeColorTextIntoSingleWords() {
        assertEquals(Set.of("胡桃色", "黑色"), CatalogColorWords.words("胡桃色 黑色"));
        assertEquals(List.of("复古黑", "米白色", "原木色", "白色"),
            List.copyOf(CatalogColorWords.words("复古黑+米白色/原木色，白色")));
        assertEquals(Set.of("月影胡桃", "海鸥灰"), CatalogColorWords.words("月影胡桃+海鸥灰"));
        assertTrue(CatalogColorWords.words("/").isEmpty(), "纯分隔符不产生颜色词");
        assertTrue(CatalogColorWords.words(null).isEmpty());
    }

    @Test
    void dropsHardwareConfigurationAndPatternWords() {
        assertEquals(Set.of("暮山黑橡"), CatalogColorWords.words("暮山黑橡+深灰银钢脚+独立副柜"));
        assertEquals(Set.of("暮山黑橡"), CatalogColorWords.words("暮山黑橡+乌金石茶盘+烧水壶"));
        assertEquals(Set.of("暮山黑橡"), CatalogColorWords.words("暮山黑橡+哑黑铝框+灯带"));
        assertEquals(Set.of("暮山黑橡"), CatalogColorWords.words("暮山黑橡+双电机升降台+灯带"));
        assertTrue(CatalogColorWords.words("电力轨道").isEmpty());
        assertTrue(CatalogColorWords.words("图样色").isEmpty());
        assertTrue(CatalogColorWords.words("图样色可选").isEmpty());
        assertTrue(CatalogColorWords.words("人工手绘，颜色不统一").isEmpty());
    }

    @Test
    void stripsFinishSuffixBeforeMatching() {
        assertEquals(Set.of("黄棕色"), CatalogColorWords.words("黄棕色实色漆"));
        assertEquals(Set.of("酒红"), CatalogColorWords.words("酒红混纺"));
        assertEquals(Set.of("深棕"), CatalogColorWords.words("深棕/生态皮"));
    }

    @Test
    void keepsOrdinaryColorWords() {
        for (String color : List.of("浅灰", "深灰黑", "鼠尾草绿", "哑光黑", "原木色", "雾山核桃", "液态银", "侘寂浅色")) {
            assertEquals(Set.of(color), CatalogColorWords.words(color), color);
        }
    }

    @Test
    void matchesWholeColorWordOnly() {
        assertTrue(CatalogColorWords.matches("胡桃色 黑色", "黑色"));
        assertTrue(CatalogColorWords.matches("胡桃色 黑色", "胡桃色"));
        assertTrue(CatalogColorWords.matches("胡桃色 黑色", "胡桃"), "胡桃与胡桃色是同义写法");
        assertFalse(CatalogColorWords.matches("胡桃色 黑色", "白色"));
        assertFalse(CatalogColorWords.matches(null, "黑色"));
        assertFalse(CatalogColorWords.matches("胡桃色", ""));
    }

    @Test
    void expandsAndDeduplicatesAcrossProducts() {
        List<String> colors = CatalogColorWords.expand(List.of("侘寂浅色 复古黑", "侘寂浅色 复古黑 胡桃色", "电力轨道", "番茄红"));
        assertEquals(List.of("侘寂浅色", "复古黑", "胡桃色", "番茄红"), colors);
    }

    @Test
    void mergesSynonymousColorWritingsIntoOneOption() {
        assertEquals(List.of("黑色", "灰色", "复古黑"), CatalogColorWords.expand(List.of("黑", "黑色", "灰", "灰色", "复古黑")));
        assertEquals(List.of("胡桃色"), CatalogColorWords.expand(List.of("胡桃", "胡桃色")));
        assertTrue(CatalogColorWords.matches("黑", "黑色"));
        assertTrue(CatalogColorWords.matches("黑色", "黑"));
        assertTrue(CatalogColorWords.matches("胡桃", "胡桃色"));
        assertFalse(CatalogColorWords.matches("复古黑", "黑"), "整词归一，不做子串匹配");
    }

    @Test
    void matchesLegacyCompositeFilterValuesWithAllWordsRequired() {
        assertTrue(CatalogColorWords.matches("纳柯+液态银", "纳柯+液态银"), "旧组合筛选值命中同样含两组词的商品");
        assertTrue(CatalogColorWords.matches("纳柯 液态银 暮山黑橡", "纳柯+液态银"), "商品多出的颜色不影响旧组合值命中");
        assertTrue(CatalogColorWords.matches("液态银 纳柯", "纳柯+液态银"), "词序不同但词集合相同仍命中");
        assertFalse(CatalogColorWords.matches("纳柯", "纳柯+液态银"), "缺少组合中的液态银则不命中");
        assertFalse(CatalogColorWords.matches("液态银", "纳柯+液态银"), "缺少组合中的纳柯则不命中");

        assertTrue(CatalogColorWords.matches("侘寂浅色 复古黑", "侘寂浅色 复古黑"));
        assertTrue(CatalogColorWords.matches("侘寂浅色/复古黑+胡桃色", "侘寂浅色 复古黑"));
        assertFalse(CatalogColorWords.matches("侘寂浅色", "侘寂浅色 复古黑"), "缺复古黑不命中");
        assertFalse(CatalogColorWords.matches("复古黑", "侘寂浅色 复古黑"), "缺侘寂浅色不命中");

        assertTrue(CatalogColorWords.matches("黑 胡桃色", "黑色 胡桃"), "组合词内部仍做黑/黑色、胡桃/胡桃色同义归一");
    }

    @Test
    void safelyRejectsBlankOrConfigOnlyFilterValues() {
        assertFalse(CatalogColorWords.matches("纳柯+液态银", null));
        assertFalse(CatalogColorWords.matches("纳柯+液态银", ""));
        assertFalse(CatalogColorWords.matches("纳柯+液态银", "   "));
        assertFalse(CatalogColorWords.matches("纳柯+液态银", "电力轨道+烧水壶"), "筛选值全是配置词时拆词为空，不匹配");
        assertFalse(CatalogColorWords.matches("纳柯+液态银", "灯带"), "筛选值为单一配置词时不匹配");
        assertTrue(CatalogColorWords.matches("纳柯+液态银+电力轨道", "电力轨道+液态银"),
            "筛选值里混有配置词时剔除配置词，只按剩余颜色词匹配");
        assertEquals(List.of("纳柯 液态银"),
            CatalogColorWords.rawsContaining(List.of("纳柯 液态银", "纳柯", "液态银"), "纳柯+液态银"),
            "rawsContaining（LocalCatalogReader 下推链路）同样按组合词 AND 过滤");
    }

    @Test
    void collectsRawColorTextsContainingSelectedWord() {
        List<String> raws = List.of("侘寂浅色 复古黑", "侘寂浅色 复古黑 胡桃色", "侘寂浅色 胡桃色 复古黑", "番茄红");
        assertEquals(List.of("侘寂浅色 复古黑 胡桃色", "侘寂浅色 胡桃色 复古黑"),
            CatalogColorWords.rawsContaining(raws, "胡桃色"));
        assertTrue(CatalogColorWords.rawsContaining(raws, "墨绿").isEmpty());
    }
}
