package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 校验并规范化决策卡结构化答案，编码与交互原型保持一致。 */
final class DecisionCardAnswerValidator {
    static final Set<String> CATEGORIES = Set.of("delivery", "quality", "budget", "layout", "style", "redlines");
    static final Set<String> SOURCES = Set.of("ai", "confirmed", "default");
    private static final java.util.regex.Pattern NO_RESTRICTION_STATEMENT = java.util.regex.Pattern.compile(
        "(暂无?|没有|无)[^。；\\n]{0,12}(特殊限制|特殊要求|其他限制|特别限制|限制条件)");
    private static final java.util.regex.Pattern NO_RESTRICTION_BRIEF = java.util.regex.Pattern.compile(
        "(无特殊限制|没有特殊限制|暂无特殊限制|无限制要求)");
    private static final Set<String> ROOM_IDS = Set.of(
        "reception", "executive", "boardroom", "meeting_s", "open_office", "pantry");
    private static final Set<String> DELIVERY_TIERS = Set.of("LE_10", "10_30", "30_45", "GT_45", "UNKNOWN");
    private static final Set<String> SPLIT_MODES = Set.of("ALL_10", "WORKSTATION_ONLY_10", "CUSTOM_10", "DEFAULT_ALL_10");
    private static final Set<String> PROGRESS_STAGES = Set.of("PRE_WORK", "IN_PROGRESS", "FINISHING", "READY", "SKIP");
    private static final Set<String> QUALITY_MODES = Set.of("ALL_HIGH", "SPLIT", "ALL_B", "UNKNOWN");
    private static final Set<String> BUDGET_TIERS = Set.of("LE_500", "500_900", "900_1500", "GT_1500", "CUSTOM", "UNKNOWN");
    private static final Set<String> CONFLICT_RESOLUTIONS = Set.of("CAP_BUDGET", "KEEP_QUALITY");
    private static final Set<String> LAYOUT_PATTERNS = Set.of("COMPACT_120", "FLAT_6PLUS1", "COMFORT_140", "CREATIVE_Y120", "UNKNOWN");
    private static final Set<String> COMPACT_PREFS = Set.of("EXACT_SEATS", "COMFORT_AISLE", "UNKNOWN");
    private static final Set<String> Y_SAME_FACTORY = Set.of("STRICT_SAME", "ALLOW_MIX");
    private static final Set<String> STYLE_TONES = Set.of("MODERN_MINIMAL", "BUSINESS_STEADY", "WARM_CREATIVE", "LUXURY_FLAGSHIP", "UNKNOWN");
    private static final Set<String> BIDDING_TAGS = Set.of("TEN_RING_E0", "FLAME_RETARDANT", "BIFMA_EN1335");
    private static final Set<String> ELEVATOR_DEPTHS = Set.of("LE_1800", "1800_2200", "KNOCKDOWN_FIRST");
    private static final Set<String> CATALOG_SCOPES = Set.of("PRIVATE_PLUS_PUBLIC", "PRIVATE_ONLY");

    private DecisionCardAnswerValidator() {
    }

    static boolean isCategory(String category) {
        return category != null && CATEGORIES.contains(category);
    }

    static boolean isValidSource(String source) {
        return source != null && SOURCES.contains(source);
    }

    /** 只有原文明确写了“无特殊限制/暂无其他限制”等否定表述，才允许把 noneExplicit 当作答案。 */
    static boolean hasExplicitNoRestrictionStatement(String sourceText) {
        if (sourceText == null || sourceText.isBlank()) return false;
        return NO_RESTRICTION_STATEMENT.matcher(sourceText).find()
            || NO_RESTRICTION_BRIEF.matcher(sourceText).find();
    }

    /** AI 抽取结果中的 UNKNOWN 仅表示未识别/不确定，不能当作已匹配的答案跳过题目。 */
    static boolean isUnresolvedExtraction(String category, Map<String, Object> value) {
        if (value == null) return true;
        return switch (category) {
            case "delivery" -> "UNKNOWN".equals(value.get("tier"));
            case "quality" -> "UNKNOWN".equals(value.get("mode"));
            case "budget" -> "UNKNOWN".equals(value.get("tier"));
            case "layout" -> "UNKNOWN".equals(value.get("pattern"));
            case "style" -> "UNKNOWN".equals(value.get("tone"));
            default -> false;
        };
    }

    static Map<String, Object> normalize(String category, Map<String, Object> raw) {
        if (!isCategory(category)) throw new BusinessException("未知的决策卡题目：" + category);
        if (raw == null) throw new BusinessException("决策卡答案内容不能为空");
        return switch (category) {
            case "delivery" -> normalizeDelivery(raw);
            case "quality" -> normalizeQuality(raw);
            case "budget" -> normalizeBudget(raw);
            case "layout" -> normalizeLayout(raw);
            case "style" -> normalizeStyle(raw);
            case "redlines" -> normalizeRedlines(raw);
            default -> throw new BusinessException("未知的决策卡题目：" + category);
        };
    }

    private static Map<String, Object> normalizeDelivery(Map<String, Object> raw) {
        String tier = requiredEnum(raw.get("tier"), DELIVERY_TIERS, "交期策略");
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("tier", tier);
        if ("LE_10".equals(tier)) {
            String splitMode = optionalEnum(raw.get("urgentSplitMode"), SPLIT_MODES, "WORKSTATION_ONLY_10", "交期分批方式");
            List<String> zones = optionalRooms(raw.get("urgentZones"), List.of("open_office"), "急用空间");
            value.put("urgentSplitMode", splitMode);
            value.put("urgentZones", zones);
        } else if ("UNKNOWN".equals(tier)) {
            String stage = optionalEnum(raw.get("progressStage"), PROGRESS_STAGES, "SKIP", "装修进度");
            value.put("progressStage", stage);
        }
        return value;
    }

    private static Map<String, Object> normalizeQuality(Map<String, Object> raw) {
        String mode = requiredEnum(raw.get("mode"), QUALITY_MODES, "品质配比");
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("mode", mode);
        if ("SPLIT".equals(mode)) {
            value.put("highZones", optionalRooms(raw.get("highZones"),
                List.of("reception", "executive", "boardroom"), "核心高配空间"));
            value.put("upgradeToS", optionalBoolean(raw.get("upgradeToS"), false));
        } else if ("ALL_HIGH".equals(mode)) {
            value.put("upgradeToS", optionalBoolean(raw.get("upgradeToS"), false));
        }
        return value;
    }

    private static Map<String, Object> normalizeBudget(Map<String, Object> raw) {
        String tier = requiredEnum(raw.get("tier"), BUDGET_TIERS, "预算区间");
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("tier", tier);
        if ("CUSTOM".equals(tier)) {
            String amount = normalizeAmount(raw.get("customWan"));
            if (amount == null) throw new BusinessException("预算自定义金额必须为正数");
            value.put("customWan", amount);
        }
        Object resolution = raw.get("conflictResolution");
        if (resolution != null && !String.valueOf(resolution).isBlank()) {
            value.put("conflictResolution", requiredEnum(resolution, CONFLICT_RESOLUTIONS, "预算品质取舍"));
        }
        return value;
    }

    private static Map<String, Object> normalizeLayout(Map<String, Object> raw) {
        String pattern = requiredEnum(raw.get("pattern"), LAYOUT_PATTERNS, "布局方式");
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("pattern", pattern);
        if ("COMPACT_120".equals(pattern)) {
            String targetSeats = normalizeNonNegativeInteger(raw.get("targetSeats"));
            String compactPref = optionalEnum(raw.get("compactPref"), COMPACT_PREFS,
                targetSeats.isEmpty() ? "COMFORT_AISLE" : "EXACT_SEATS", "紧凑排布偏好");
            value.put("targetSeats", targetSeats);
            value.put("compactPref", compactPref);
        } else if ("CREATIVE_Y120".equals(pattern)) {
            value.put("ySameFactory", optionalEnum(raw.get("ySameFactory"), Y_SAME_FACTORY, "STRICT_SAME", "Y型桌同厂偏好"));
        }
        return value;
    }

    private static Map<String, Object> normalizeStyle(Map<String, Object> raw) {
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("tone", requiredEnum(raw.get("tone"), STYLE_TONES, "风格基调"));
        return value;
    }

    private static Map<String, Object> normalizeRedlines(Map<String, Object> raw) {
        boolean noneExplicit = optionalBoolean(raw.get("noneExplicit"), false);
        boolean bidding = !noneExplicit && optionalBoolean(raw.get("bidding"), false);
        boolean noLacquer = !noneExplicit && optionalBoolean(raw.get("noLacquer"), false);
        boolean elevatorLimit = !noneExplicit && optionalBoolean(raw.get("elevatorLimit"), false);
        boolean catalogLimit = !noneExplicit && optionalBoolean(raw.get("catalogLimit"), false);
        if (!noneExplicit && !bidding && !noLacquer && !elevatorLimit && !catalogLimit) {
            throw new BusinessException("合规与限制至少选择一项");
        }
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("bidding", bidding);
        value.put("biddingTags", bidding
            ? enumList(raw.get("biddingTags"), BIDDING_TAGS, List.of("TEN_RING_E0"), "招投标子项")
            : List.of("TEN_RING_E0"));
        value.put("noLacquer", noLacquer);
        value.put("elevatorLimit", elevatorLimit);
        value.put("elevatorDepth", optionalEnum(raw.get("elevatorDepth"), ELEVATOR_DEPTHS, "KNOCKDOWN_FIRST", "货梯深度"));
        value.put("catalogLimit", catalogLimit);
        value.put("catalogScope", optionalEnum(raw.get("catalogScope"), CATALOG_SCOPES, "PRIVATE_PLUS_PUBLIC", "货源范围"));
        value.put("noneExplicit", noneExplicit);
        return value;
    }

    private static String requiredEnum(Object raw, Set<String> allowed, String label) {
        if (!(raw instanceof String text) || !allowed.contains(text)) {
            throw new BusinessException(label + "取值无效");
        }
        return text;
    }

    private static String optionalEnum(Object raw, Set<String> allowed, String defaultValue, String label) {
        if (raw == null || (raw instanceof String text && text.isBlank())) return defaultValue;
        return requiredEnum(raw, allowed, label);
    }

    private static boolean optionalBoolean(Object raw, boolean defaultValue) {
        if (raw == null) return defaultValue;
        if (raw instanceof Boolean bool) return bool;
        if (raw instanceof String text) {
            if ("true".equalsIgnoreCase(text)) return true;
            if ("false".equalsIgnoreCase(text)) return false;
        }
        throw new BusinessException("决策卡布尔取值无效");
    }

    private static List<String> optionalRooms(Object raw, List<String> defaults, String label) {
        if (raw == null) return new ArrayList<>(defaults);
        if (!(raw instanceof List<?> list)) throw new BusinessException(label + "格式无效");
        LinkedHashSet<String> result = new LinkedHashSet<>();
        for (Object item : list) {
            if (item instanceof String id && ROOM_IDS.contains(id)) result.add(id);
        }
        if (result.isEmpty()) throw new BusinessException(label + "至少选择一项");
        return new ArrayList<>(result);
    }

    private static List<String> enumList(Object raw, Set<String> allowed, List<String> defaults, String label) {
        if (raw == null) return new ArrayList<>(defaults);
        if (!(raw instanceof List<?> list)) throw new BusinessException(label + "格式无效");
        LinkedHashSet<String> result = new LinkedHashSet<>();
        for (Object item : list) {
            if (!(item instanceof String code) || !allowed.contains(code)) {
                throw new BusinessException(label + "包含无效取值");
            }
            result.add(code);
        }
        if (result.isEmpty()) throw new BusinessException(label + "至少选择一项");
        return new ArrayList<>(result);
    }

    private static String normalizeAmount(Object raw) {
        if (raw == null) return null;
        double amount;
        try {
            if (raw instanceof Number number) amount = number.doubleValue();
            else if (raw instanceof String text && !text.isBlank()) amount = Double.parseDouble(text.trim());
            else return null;
        } catch (NumberFormatException e) {
            return null;
        }
        if (!Double.isFinite(amount) || amount <= 0) return null;
        if (Math.abs(amount - Math.rint(amount)) < 1e-9) return String.valueOf((long) amount);
        return java.math.BigDecimal.valueOf(amount).stripTrailingZeros().toPlainString();
    }

    private static String normalizeNonNegativeInteger(Object raw) {
        if (raw == null) return "";
        if (raw instanceof String text) {
            String trimmed = text.trim();
            if (trimmed.isEmpty()) return "";
            try {
                int value = Integer.parseInt(trimmed);
                if (value <= 0) throw new BusinessException("目标工位数必须为正整数");
                return String.valueOf(value);
            } catch (NumberFormatException e) {
                throw new BusinessException("目标工位数必须为正整数");
            }
        }
        if (raw instanceof Number number) {
            double value = number.doubleValue();
            if (value <= 0 || Math.abs(value - Math.rint(value)) > 1e-9) {
                throw new BusinessException("目标工位数必须为正整数");
            }
            return String.valueOf((long) value);
        }
        throw new BusinessException("目标工位数必须为正整数");
    }
}
