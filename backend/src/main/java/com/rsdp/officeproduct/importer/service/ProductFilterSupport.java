package com.rsdp.officeproduct.importer.service;

import java.math.BigDecimal;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public final class ProductFilterSupport {

    private static final List<Rule> SPACE_RULES = List.of(
        new Rule("职员台", "STAFF"),
        new Rule("主管台", "MANAGER"),
        new Rule("高管台", "SENIOR_MANAGER"),
        new Rule("总裁台", "PRESIDENT"),
        new Rule("会议台", "MEETING"),
        new Rule("洽谈台", "NEGOTIATION"),
        new Rule("前台", "RECEPTION"),
        new Rule("茶台", "PANTRY"),
        new Rule("茶水柜", "PANTRY")
    );

    /**
     * 新增空间场景补充规则：仅在原办公空间规则（SPACE_RULES）未命中时尝试，命中不到仍 UNSPECIFIED。
     * 关键词依据原型空间系列与家居命名习惯，先显式场景词后家具词，避免宽泛误判：
     * - 显式场景词：客厅/餐厅/书房/卧室（居家四类空间）；商业/洽谈/接待/展示（未带「洽谈台」「前台」等办公字样的
     *   商业洽谈接待与展示家具，如洽谈椅、接待沙发、展示柜）；医疗/医用（医疗空间）；别墅/豪宅（别墅豪宅）；特殊功能（特殊功能空间）。
     * - 家具词兜底：沙发→LIVING（客厅休闲主家具）、餐桌/餐椅→DINING、书桌→STUDY、床→BEDROOM（床头柜归卧室空间合理）。
     * 显式场景词优先于家具词，因此「别墅沙发」归 VILLA、「医用床」归 MEDICAL 而不被家具词抢占。
     */
    private static final List<Rule> EXTRA_SPACE_RULES = List.of(
        new Rule("客厅", "LIVING"),
        new Rule("餐厅", "DINING"),
        new Rule("书房", "STUDY"),
        new Rule("卧室", "BEDROOM"),
        new Rule("商业", "COMMERCIAL"),
        new Rule("洽谈", "COMMERCIAL"),
        new Rule("接待", "COMMERCIAL"),
        new Rule("展示", "COMMERCIAL"),
        new Rule("医疗", "MEDICAL"),
        new Rule("医用", "MEDICAL"),
        new Rule("别墅", "VILLA"),
        new Rule("豪宅", "VILLA"),
        new Rule("特殊功能", "SPECIAL"),
        new Rule("沙发", "LIVING"),
        new Rule("餐桌", "DINING"),
        new Rule("餐椅", "DINING"),
        new Rule("书桌", "STUDY"),
        new Rule("床", "BEDROOM")
    );

    public static final List<String> FEATURE_CODES = List.of(
        "CABLE_HOLE", "UPHOLSTERED_SEAT", "NAP", "TABLE_TOP", "LEISURE",
        "MODULAR", "TUCK_UNDER_DESK", "FOLDABLE", "SPACE_SAVING"
    );

    private static final List<Rule> STORAGE_RULES = List.of(
        new Rule("活动小柜", "MOBILE_SMALL_CABINET"),
        new Rule("长副柜", "LONG_SIDE_CABINET"),
        new Rule("高柜", "HIGH_CABINET"),
        new Rule("背柜", "BACK_CABINET"),
        new Rule("支撑柜", "SUPPORT_CABINET"),
        new Rule("副柜", "SIDE_CABINET"),
        new Rule("抽屉", "DRAWER")
    );

    private static final Set<String> ALLOWED_COLORS = Set.of(
        "雅士白", "蜜芽胡桃", "液态银", "纳柯", "暮山黑橡", "月影胡桃", "海鸥灰",
        "爱马仕橙", "天使白", "灰绿色(扪布)", "高级灰", "棕色", "灰色"
    );

    private ProductFilterSupport() {}

    public record Source(String productLevel, String productName, String colorPrimaryName,
                         String description, List<Variant> variants) {
        public Source {
            variants = variants == null ? List.of() : List.copyOf(variants);
        }

        public record Variant(String materialText, BigDecimal widthMm) {}
    }

    /** 尺寸区间按 2026-11-25 主库 185 个商品的 23 种真实宽度分布划定；边界为大于下限、含上限。 */
    public record WidthRange(String code, String label, Integer minExclusive, Integer maxInclusive) {
        public boolean contains(BigDecimal width) {
            if (width == null) return false;
            return (minExclusive == null || width.compareTo(BigDecimal.valueOf(minExclusive)) > 0)
                && (maxInclusive == null || width.compareTo(BigDecimal.valueOf(maxInclusive)) <= 0);
        }
    }

    public static final List<WidthRange> WIDTH_RANGES = List.of(
        new WidthRange("LE_1000", "1m及以下", null, 1000),
        new WidthRange("R1000_1200", "1–1.2m", 1000, 1200),
        new WidthRange("R1200_1600", "1.2–1.6m", 1200, 1600),
        new WidthRange("R1600_2000", "1.6–2m", 1600, 2000),
        new WidthRange("R2000_2400", "2–2.4m", 2000, 2400),
        new WidthRange("R2400_2800", "2.4–2.8m", 2400, 2800),
        new WidthRange("GT_2800", "2.8m以上", 2800, null)
    );

    public static String widthRangeCode(BigDecimal width) {
        if (width == null) return "UNSPECIFIED";
        for (WidthRange range : WIDTH_RANGES) {
            if (range.contains(width)) return range.code();
        }
        return "UNSPECIFIED";
    }

    public static boolean widthInRanges(BigDecimal width, List<String> codes) {
        if (codes.isEmpty()) return true;
        if (width == null) return codes.contains("UNSPECIFIED");
        return WIDTH_RANGES.stream().anyMatch(range -> codes.contains(range.code()) && range.contains(width));
    }

    public record Attributes(String productLevel, String spaceType, String productType,
                             Set<String> colorNames, Set<String> legTypes, String storageType,
                             Set<String> widthRanges, List<Source.Variant> variants,
                             Set<String> derivedMaterials, Set<String> features) {
        public Attributes {
            colorNames = Set.copyOf(colorNames);
            legTypes = Set.copyOf(legTypes);
            widthRanges = Set.copyOf(widthRanges);
            variants = List.copyOf(variants);
            derivedMaterials = Set.copyOf(derivedMaterials);
            features = Set.copyOf(features);
        }

        public boolean matches(ProductFilter filter) {
            return filter.matches(this);
        }
    }

    private record Rule(String keyword, String code) {}

    public static Attributes attributes(Source source) {
        Set<String> widthRanges = new LinkedHashSet<>();
        for (Source.Variant variant : source.variants()) {
            widthRanges.add(widthRangeCode(variant.widthMm()));
        }
        if (widthRanges.isEmpty()) widthRanges.add("UNSPECIFIED");
        String productType = productType(source.productName());
        return new Attributes(source.productLevel(), spaceType(source.productName()),
            productType, colorNames(source.colorPrimaryName()),
            legTypes(source.productName(), source.description()),
            storageType(source.productName(), source.description()), widthRanges, source.variants(),
            derivedMaterials(source.productName()), features(source.productName(), productType));
    }

    public static String spaceType(String name) {
        String officeSpace = firstMatch(name, SPACE_RULES, null);
        if (officeSpace != null) return officeSpace;
        return firstMatch(name, EXTRA_SPACE_RULES, "UNSPECIFIED");
    }

    /** 先具体后笼统：文件柜优先于柜类，茶几边几优先于桌类，台柜优先于台/桌，床优先于沙发（床头柜除外）。 */
    public static String productType(String name) {
        String text = text(name);
        if (text.contains("文件柜")) return "FILE_CABINET";
        if (text.contains("茶几") || text.contains("边几")) return "COFFEE_TABLE";
        if (text.contains("台柜")) return "COUNTER";
        if (text.contains("床") && !text.contains("床头柜")) return "BED";
        if (text.contains("沙发")) return "SOFA";
        if (text.contains("椅")) return "CHAIR";
        if (text.contains("台") || text.contains("桌")) return "DESK";
        if (text.contains("柜")) return "CABINET";
        return "UNCLASSIFIED";
    }

    /** 按商品名派生材质标签（原型 productTags 收敛版）：只匹配「真皮」不匹配单独的「皮」，避免误伤仿皮/皮饰名称。 */
    public static Set<String> derivedMaterials(String name) {
        String value = text(name);
        Set<String> tags = new LinkedHashSet<>();
        if (value.contains("真皮")) tags.add("真皮");
        if (containsAny(value, "布艺", "布", "软包", "绒")) tags.add("软包面料");
        if (containsAny(value, "实木", "胡桃", "橡木", "原木", "檀", "木框")) tags.add("实木木质");
        if (value.contains("玻璃")) tags.add("玻璃展示");
        return tags;
    }

    /** 功能特点标签（与品类派生 + 名称关键词）：字典与顺序见 FEATURE_CODES。 */
    public static Set<String> features(String name, String productType) {
        String value = text(name);
        Set<String> features = new LinkedHashSet<>();
        if ("CABINET".equals(productType) || "FILE_CABINET".equals(productType) || value.contains("穿线")) {
            features.add("CABLE_HOLE");
        }
        if ("SOFA".equals(productType) || "BED".equals(productType)) features.add("UPHOLSTERED_SEAT");
        if ("SOFA".equals(productType)) features.add("NAP");
        if ("DESK".equals(productType) || "COFFEE_TABLE".equals(productType) || "COUNTER".equals(productType)) {
            features.add("TABLE_TOP");
        }
        if (containsAny(value, "休闲", "单椅", "扶手")) features.add("LEISURE");
        if (containsAny(value, "模块", "转角", "组合")) features.add("MODULAR");
        if ("CHAIR".equals(productType)) features.add("TUCK_UNDER_DESK");
        if (containsAny(value, "折叠", "伸缩")) features.add("FOLDABLE");
        if ("BED".equals(productType)) features.add("SPACE_SAVING");
        return features;
    }

    public static Set<String> colorNames(String raw) {
        Set<String> colors = new LinkedHashSet<>();
        for (String part : text(raw).split("\\+")) {
            String value = part.trim();
            if (ALLOWED_COLORS.contains(value)) colors.add(value);
        }
        return colors;
    }

    public static Set<String> legTypes(String name, String description) {
        String text = text(name) + " " + text(description);
        Set<String> legs = new LinkedHashSet<>();
        if (text.contains("钢脚")) legs.add("STEEL");
        if (text.contains("支撑柜")) legs.add("SUPPORT_CABINET");
        if (legs.isEmpty()) legs.add("UNSPECIFIED");
        return legs;
    }

    public static String storageType(String name, String description) {
        String fromName = firstMatch(name, STORAGE_RULES, null);
        if (fromName != null) return fromName;
        return firstMatch(description, STORAGE_RULES, "UNSPECIFIED");
    }

    private static String firstMatch(String text, List<Rule> rules, String fallback) {
        String value = text(text);
        for (Rule rule : rules) {
            if (value.contains(rule.keyword())) return rule.code();
        }
        return fallback;
    }

    private static boolean containsAny(String text, String... keywords) {
        for (String keyword : keywords) {
            if (text.contains(keyword)) return true;
        }
        return false;
    }

    private static String text(String value) {
        return value == null ? "" : value.strip();
    }
}
