package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionAnswerDto;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 将决策卡最终答案同步生成/更新为项目需求的编号要点（固定顺序）。 */
final class DecisionRequirementTextComposer {
    private static final List<String> ORDER = List.of("delivery", "quality", "budget", "layout", "style", "redlines");
    private static final Pattern NUMBER_PREFIX = Pattern.compile("^\\s*\\d+\\s*[.、)）]\\s*");
    private static final Pattern SENTENCE_SPLIT = Pattern.compile("[。！？!?；;，,\\r\\n]+");
    private static final Map<String, Pattern> CATEGORY_PATTERNS = Map.of(
        "delivery", Pattern.compile("交期|交货|工期|供货周期|交付周期|交付时间|供货与安装|交付"),
        "quality", Pattern.compile("品质|质量档次|档次|等级|A级|B级|S级|品质配比"),
        "budget", Pattern.compile("预算|造价|采购总价|元/㎡|万元"),
        "layout", Pattern.compile("布局|排布|工位|对坐|排位|空间规划"),
        "style", Pattern.compile("风格|调性|极简|商务风|轻奢|创意风"),
        "redlines", Pattern.compile("合规|限制|招投标|资质|油漆|货梯|私有库|公海库")
    );
    private static final Map<String, String> ROOM_SHORT = Map.of(
        "reception", "前台", "executive", "总裁办公室", "boardroom", "大会议室",
        "meeting_s", "小会议室", "open_office", "开放办公区", "pantry", "茶水休闲区"
    );

    private DecisionRequirementTextComposer() {
    }

    static String merge(String existingText, Map<String, OfficeDecisionAnswerDto> answers) {
        Map<String, String> generated = generate(answers);
        if (generated.isEmpty()) return existingText == null ? "" : existingText;
        List<String> lines = new ArrayList<>();
        Set<String> used = new LinkedHashSet<>();
        if (existingText != null && !existingText.isBlank()) {
            String[] sentences = SENTENCE_SPLIT.split(existingText);
            for (String raw : sentences) {
                String sentence = NUMBER_PREFIX.matcher(raw.trim()).replaceFirst("").trim();
                if (sentence.isEmpty()) continue;
                String category = detectCategory(sentence);
                if (category != null && generated.containsKey(category)) {
                    if (!used.contains(category)) {
                        lines.add(generated.get(category));
                        used.add(category);
                    }
                } else {
                    lines.add(sentence);
                }
            }
        }
        for (String category : ORDER) {
            String point = generated.get(category);
            if (point == null || used.contains(category)) continue;
            lines.add(point);
            used.add(category);
        }
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < lines.size(); i++) {
            if (i > 0) text.append('\n');
            text.append(i + 1).append(". ").append(lines.get(i));
        }
        return text.toString();
    }

    private static String detectCategory(String line) {
        String best = null;
        int bestLength = 0;
        for (String category : ORDER) {
            Pattern pattern = CATEGORY_PATTERNS.get(category);
            if (pattern != null && pattern.matcher(line).find()) {
                String keyword = pattern.pattern();
                int length = matchedKeywordLength(line, category);
                if (length > bestLength) {
                    best = category;
                    bestLength = length;
                }
            }
        }
        return best;
    }

    private static int matchedKeywordLength(String line, String category) {
        return switch (category) {
            case "delivery" -> containsAny(line, "交货周期", "交付周期", "交付时间", "供货周期", "供货与安装", "交期", "交货", "工期", "交付") ? 4 : 0;
            case "quality" -> containsAny(line, "品质配比", "质量档次", "品质", "档次", "等级", "A级", "B级", "S级") ? 3 : 0;
            case "budget" -> containsAny(line, "采购预算", "预算", "造价", "采购总价", "元/㎡", "万元") ? 3 : 0;
            case "layout" -> containsAny(line, "空间规划", "布局", "排布", "工位", "对坐", "排位") ? 3 : 0;
            case "style" -> containsAny(line, "风格基调", "风格", "调性", "极简", "商务风", "轻奢", "创意风") ? 3 : 0;
            case "redlines" -> containsAny(line, "合规与限制", "合规", "限制", "招投标", "资质", "油漆", "货梯", "私有库", "公海库") ? 3 : 0;
            default -> 0;
        };
    }

    private static boolean containsAny(String text, String... keys) {
        for (String key : keys) if (text.contains(key)) return true;
        return false;
    }

    private static Map<String, String> generate(Map<String, OfficeDecisionAnswerDto> answers) {
        Map<String, String> result = new LinkedHashMap<>();
        if (answers == null) return result;
        for (String category : ORDER) {
            OfficeDecisionAnswerDto answer = answers.get(category);
            if (answer == null || answer.getValue() == null) continue;
            String line = pointFor(category, answer.getValue());
            if (line != null && !line.isBlank()) result.put(category, line);
        }
        return result;
    }

    private static String pointFor(String category, Map<String, Object> value) {
        return switch (category) {
            case "delivery" -> deliveryPoint(value);
            case "quality" -> qualityPoint(value);
            case "budget" -> budgetPoint(value);
            case "layout" -> layoutPoint(value);
            case "style" -> stylePoint(value);
            case "redlines" -> redlinesPoint(value);
            default -> null;
        };
    }

    private static String deliveryPoint(Map<String, Object> value) {
        String tier = str(value.get("tier"));
        if ("LE_10".equals(tier)) {
            String split = str(value.get("urgentSplitMode"));
            if ("WORKSTATION_ONLY_10".equals(split)) return "项目交付周期为职员办公区10天以内，其他区域20~35天分批交付";
            if ("CUSTOM_10".equals(split)) {
                List<String> zones = rooms(value.get("urgentZones"), ROOM_SHORT);
                return "项目交付周期为" + (zones.isEmpty() ? "指定空间" : String.join("、", zones)) + "10天以内，其他区域30天以内";
            }
            return "项目交付周期为10天以内";
        }
        if ("10_30".equals(tier)) return "项目交付周期为10~30天";
        if ("30_45".equals(tier)) return "项目交付周期为30~45天";
        if ("GT_45".equals(tier)) return "项目交付周期为45天以上";
        if ("UNKNOWN".equals(tier)) {
            String stage = str(value.get("progressStage"));
            return switch (stage == null ? "" : stage) {
                case "PRE_WORK" -> "项目尚未进场，预计交付周期45天以上";
                case "IN_PROGRESS" -> "项目硬装施工中，预计交付周期30~45天";
                case "FINISHING" -> "项目硬装收尾，预计交付周期10~30天";
                case "READY" -> "项目已完工空场，预计交付周期10天以内";
                default -> "项目交付周期暂未明确（按常规30~45天）";
            };
        }
        return null;
    }

    private static String qualityPoint(Map<String, Object> value) {
        String mode = str(value.get("mode"));
        boolean upgradeToS = Boolean.TRUE.equals(value.get("upgradeToS"));
        if ("ALL_HIGH".equals(mode)) return upgradeToS ? "家具品质要求为全空间A级，重点区域可升级至S级" : "家具品质要求为全空间A级";
        if ("SPLIT".equals(mode)) {
            List<String> zones = rooms(value.get("highZones"), ROOM_SHORT);
            String high = zones.isEmpty() ? "核心形象区" : String.join("、", zones);
            return "家具品质要求为" + high + (upgradeToS ? "S/A级" : "A级") + "，其他区域B级";
        }
        if ("ALL_B".equals(mode)) return "家具品质要求为全空间B级";
        if ("UNKNOWN".equals(mode)) return "家具品质要求暂未明确（默认形象区A级、其他区域B级）";
        return null;
    }

    private static String budgetPoint(Map<String, Object> value) {
        String tier = str(value.get("tier"));
        if ("LE_500".equals(tier)) return "家具采购预算为500元/㎡以内";
        if ("500_900".equals(tier)) return "家具采购预算为500~900元/㎡";
        if ("900_1500".equals(tier)) return "家具采购预算为900~1500元/㎡";
        if ("GT_1500".equals(tier)) return "家具采购预算为1500元/㎡以上";
        if ("CUSTOM".equals(tier) && value.get("customWan") != null) {
            return "家具采购预算为" + str(value.get("customWan")) + "万元";
        }
        if ("UNKNOWN".equals(tier)) return "家具采购预算暂未明确（按品质预估）";
        return null;
    }

    private static String layoutPoint(Map<String, Object> value) {
        String pattern = str(value.get("pattern"));
        if ("COMPACT_120".equals(pattern)) {
            String seats = str(value.get("targetSeats"));
            return "开放办公区采用1.2m紧凑型对坐排布" + (seats == null || seats.isBlank() ? "" : "，目标至少" + seats + "个工位");
        }
        if ("FLAT_6PLUS1".equals(pattern)) return "开放办公区采用1.2~1.4m对坐加6+1主管岛排布";
        if ("COMFORT_140".equals(pattern)) return "开放办公区采用1.4~1.6m大工位配落地侧柜和屏风排布";
        if ("CREATIVE_Y120".equals(pattern)) {
            return "ALLOW_MIX".equals(str(value.get("ySameFactory")))
                ? "开放办公区采用Y型120°创意混排，允许不同款式混搭" : "开放办公区采用Y型120°创意混排，要求同厂同系列";
        }
        if ("UNKNOWN".equals(pattern)) return "开放办公区布局暂未明确（默认1.2~1.4m标准对坐）";
        return null;
    }

    private static String stylePoint(Map<String, Object> value) {
        String tone = str(value.get("tone"));
        return switch (tone == null ? "" : tone) {
            case "MODERN_MINIMAL" -> "项目整体风格为现代极简/科技互联网风";
            case "BUSINESS_STEADY" -> "项目整体风格为稳重商务/金融政企风";
            case "WARM_CREATIVE" -> "项目整体风格为温暖人文/创意设计风";
            case "LUXURY_FLAGSHIP" -> "项目整体风格为轻奢高端/总部旗舰风";
            case "UNKNOWN" -> "项目整体风格暂未明确（默认现代简约百搭）";
            default -> null;
        };
    }

    private static String redlinesPoint(Map<String, Object> value) {
        if (Boolean.TRUE.equals(value.get("noneExplicit"))) return "项目无特殊合规与限制要求";
        List<String> flags = new ArrayList<>();
        if (Boolean.TRUE.equals(value.get("bidding"))) flags.add("需满足政企/招投标硬性资质要求");
        if (Boolean.TRUE.equals(value.get("noLacquer"))) flags.add("禁用油漆工艺，需环保快入驻");
        if (Boolean.TRUE.equals(value.get("elevatorLimit"))) flags.add("货梯/门洞尺寸受限，优先可拆装家具");
        if (Boolean.TRUE.equals(value.get("catalogLimit"))) {
            flags.add("PRIVATE_ONLY".equals(str(value.get("catalogScope"))) ? "仅限本企业私有库货源" : "优先本企业私有库货源");
        }
        if (flags.isEmpty()) return null;
        return "项目合规与限制要求：" + String.join("、", flags);
    }

    private static List<String> rooms(Object raw, Map<String, String> names) {
        List<String> result = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof String id) result.add(names.getOrDefault(id, id));
            }
        }
        return result;
    }

    private static String str(Object raw) {
        return raw == null ? null : String.valueOf(raw);
    }
}
