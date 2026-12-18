package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionAnswerDto;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 将决策卡最终答案同步生成/更新为项目需求的编号要点（固定顺序）。 */
@Slf4j
final class DecisionRequirementTextComposer {
    private static final List<String> ORDER = List.of("delivery", "quality", "budget", "layout", "style", "redlines");
    private static final Pattern NUMBERED_POINT = Pattern.compile("(?m)^\\h*(\\d{1,6})\\h*(?:[、)）]\\h*|\\.\\h+)");
    private static final Pattern NUMBERING_LINE_PREFIX = Pattern.compile("(?m)^(\\h*)(\\d{1,6})\\h*(?:[、)）]\\h*|\\.\\h+)");
    private static final Pattern POINT_NUMBER_PREFIX = Pattern.compile("^\\h*\\d{1,6}\\h*(?:[、)）]\\h*|\\.\\h+)");
    private static final String POINT_START = "(?m)(?:^|(?<=[。！？!?；;，]))\\h*(?:\\d{1,6}\\h*(?:[、)）]\\h*|\\.\\h+))?";
    private static final String POINT_END = "(?=\\h*(?:[。！？!?；;，]|且|并且|$))";
    private static final String AMOUNT = "(?:\\d{1,3}(?:[,，]\\d{3})+|\\d+)(?:\\.\\d+)?";
    private static final Map<String, String> SIMPLE_POINTS = Map.of(
        "delivery", "(?:项目)?(?:交期|交付(?:工期|周期|时间)|工期|交货(?:周期|时间)?|供货周期)"
            + "\\h*(?:为|[:：]|(?:需要|需|应|须)?在)?\\h*(?:小于|少于|不超过|≤|<|大于|超过|≥|>)?\\h*"
            + "\\d+(?:\\h*[~～至到-]\\h*\\d+)?\\h*天(?:以内|之内|以上|内)?",
        "budget", "(?:家具)?(?:采购)?预算\\h*(?:为|[:：]|控制在)?\\h*(?:不超过|≤)?\\h*" + AMOUNT
            + "(?:\\h*[~～至到-]\\h*" + AMOUNT + ")?\\h*(?:万元|元/㎡|元/平方米|元)(?:以内|以上)?"
    );
    private static final String GROUPED_NUMBER_SEPARATOR = "(?<=\\d)[,，](?=\\d{3}(?!\\d))";
    private static final Pattern THOUSANDS_SEPARATOR = Pattern.compile(GROUPED_NUMBER_SEPARATOR);
    private static final Pattern CLAUSE_SEPARATOR = Pattern.compile("[；;。！？!?]|(?!" + GROUPED_NUMBER_SEPARATOR + ")[,，]");
    private static final Pattern OVERALL_STYLE = Pattern.compile("(?:项目)?整体(?:风格|调性)(?:为|[:：])?"
        + "(?:现代极简(?:/科技互联网风)?|稳重商务(?:/金融政企风)?|温暖人文(?:/创意设计风)?|轻奢高端(?:/总部旗舰风)?)");
    private static final Pattern OPEN_OFFICE_SEAT_TARGET = Pattern.compile(
        "(?:开放办公区(?:需要|需|要求|计划|配置|设置|目标至少|至少)?|目标至少)\\d+个?工位");
    private static final Pattern NO_LACQUER = Pattern.compile("(?:家具)?(?:禁用|禁止使用|不得使用)油漆(?:工艺)?");
    private static final Map<String, String> ROOM_SHORT = Map.of(
        "reception", "前台", "executive", "总裁办公室", "boardroom", "大会议室",
        "meeting_s", "小会议室", "open_office", "开放办公区", "pantry", "茶水休闲区"
    );

    private DecisionRequirementTextComposer() {
    }

    static String merge(String existingText, Map<String, OfficeDecisionAnswerDto> previous,
                        Map<String, OfficeDecisionAnswerDto> changes) {
        String text = normalizeNumbering(existingText);
        Map<String, String> oldPoints = generate(previous);
        for (Map.Entry<String, String> update : generate(changes).entrySet()) {
            String category = update.getKey();
            String point = update.getValue();
            String oldPoint = oldPoints.get(category);
            Matcher match = oldPoint == null ? null : findPoint(text, Pattern.quote(oldPoint));
            if (match == null) match = findPoint(text, Pattern.quote(point));
            if (match == null && SIMPLE_POINTS.containsKey(category)) {
                match = findPoint(text, SIMPLE_POINTS.get(category));
            }
            if (match != null) {
                text = text.substring(0, match.start(1)) + point + text.substring(match.end(1));
            } else {
                text = appendPoint(text, point);
            }
        }
        return text;
    }

    /** 仅用人工确认的答案更新正文，附件中独立的要求去重后追加。 */
    static String combineWithDecisionAnswers(String existingText, String aiConclusion, Map<String, OfficeDecisionAnswerDto> answers) {
        String base = normalizeNumbering(existingText);
        String conclusion = normalizeNumbering(aiConclusion);
        Map<String, OfficeDecisionAnswerDto> confirmed = new LinkedHashMap<>();
        if (answers != null) answers.forEach((category, answer) -> {
            if (answer != null && "confirmed".equals(answer.getSource()) && answer.getValue() != null) {
                confirmed.put(category, answer);
            }
        });
        Map<String, String> decisionPoints = generate(confirmed);
        if (base.isBlank() && decisionPoints.isEmpty()) return conclusion;
        String text = decisionPoints.isEmpty() ? base : merge(base, confirmed, confirmed);
        Set<String> existingKeys = pointKeys(text);
        Set<String> coveredClauses = new HashSet<>();
        decisionPoints.forEach((category, point) -> {
            String details = "redlines".equals(category)
                ? point.replaceFirst("^项目合规与限制要求：", "").replace('、', '，') : point;
            for (String clause : CLAUSE_SEPARATOR.split(details)) coveredClauses.add(normalizePoint(clause));
        });
        List<Pattern> coveredValues = coveredValuePatterns(confirmed, decisionPoints);
        for (String line : conclusion.split("\\r?\\n")) {
            String point = POINT_NUMBER_PREFIX.matcher(line.trim()).replaceFirst("").trim();
            // A repeated model result may already be present in its original wording.
            if (point.isEmpty() || existingKeys.contains(normalizePoint(point))) continue;
            String candidate = keepUncoveredClauses(point, coveredClauses, coveredValues);
            String key = normalizePoint(candidate);
            if (key.isEmpty() || !existingKeys.add(key)) continue;
            text = appendPoint(text, candidate);
        }
        return text;
    }

    static String normalizeNumbering(String text) {
        if (text == null || text.isEmpty()) return "";
        Matcher matcher = NUMBERING_LINE_PREFIX.matcher(text);
        StringBuilder result = new StringBuilder();
        int last = 0;
        while (matcher.find()) {
            result.append(text, last, matcher.start());
            result.append(matcher.group(1)).append(matcher.group(2)).append(". ");
            last = matcher.end();
        }
        result.append(text, last, text.length());
        return result.toString();
    }

    static Map<String, OfficeDecisionAnswerDto> parseAnswers(ObjectMapper objectMapper, String json) {
        LinkedHashMap<String, OfficeDecisionAnswerDto> result = new LinkedHashMap<>();
        if (json == null || json.isBlank()) return result;
        try {
            Map<String, OfficeDecisionAnswerDto> parsed = objectMapper.readValue(json,
                new TypeReference<LinkedHashMap<String, OfficeDecisionAnswerDto>>() {});
            if (parsed != null) {
                for (Map.Entry<String, OfficeDecisionAnswerDto> entry : parsed.entrySet()) {
                    if (!DecisionCardAnswerValidator.isCategory(entry.getKey())) continue;
                    OfficeDecisionAnswerDto answer = entry.getValue();
                    if (answer == null || answer.getValue() == null || !DecisionCardAnswerValidator.isValidSource(answer.getSource())) continue;
                    result.put(entry.getKey(), answer);
                }
            }
        } catch (Exception e) {
            log.warn("项目决策卡答案解析失败，按空处理: {}", e.getMessage());
        }
        return result;
    }

    private static List<Pattern> coveredValuePatterns(Map<String, OfficeDecisionAnswerDto> confirmed,
                                                      Map<String, String> decisionPoints) {
        List<Pattern> patterns = new ArrayList<>();
        for (String category : SIMPLE_POINTS.keySet()) {
            if (decisionPoints.containsKey(category) && !"UNKNOWN".equals(confirmed.get(category).getValue().get("tier"))) {
                patterns.add(Pattern.compile(SIMPLE_POINTS.get(category)));
            }
        }
        if (decisionPoints.containsKey("style") && !"UNKNOWN".equals(confirmed.get("style").getValue().get("tone"))) {
            patterns.add(OVERALL_STYLE);
        }
        var layout = confirmed.get("layout");
        if (layout != null && "COMPACT_120".equals(layout.getValue().get("pattern"))
            && layout.getValue().get("targetSeats") != null) {
            patterns.add(OPEN_OFFICE_SEAT_TARGET);
        }
        var redlines = confirmed.get("redlines");
        if (redlines != null && Boolean.TRUE.equals(redlines.getValue().get("noLacquer"))) {
            patterns.add(NO_LACQUER);
        }
        return patterns;
    }

    private static String keepUncoveredClauses(String point, Set<String> coveredClauses, List<Pattern> coveredValues) {
        List<String> kept = new ArrayList<>();
        boolean removed = false;
        for (String clause : CLAUSE_SEPARATOR.split(point)) {
            String key = normalizePoint(clause);
            if (coveredClauses.contains(key) || coveredValues.stream().anyMatch(pattern -> pattern.matcher(key).matches())) {
                removed = true;
            } else if (!key.isEmpty()) {
                kept.add(clause.trim());
            }
        }
        return removed ? String.join("，", kept) : point;
    }

    private static Set<String> pointKeys(String text) {
        Set<String> keys = new HashSet<>();
        for (String line : text.split("\\r?\\n")) {
            String key = normalizePoint(line.trim());
            if (!key.isEmpty()) keys.add(key);
        }
        return keys;
    }

    private static String normalizePoint(String point) {
        String stripped = POINT_NUMBER_PREFIX.matcher(point.trim()).replaceFirst("").replaceAll("\\s+", "");
        return THOUSANDS_SEPARATOR.matcher(stripped).replaceAll("").replaceAll("[。；;，,：:！？!?]+$", "");
    }

    private static String appendPoint(String text, String point) {
        Matcher numbered = NUMBERED_POINT.matcher(text);
        int number = 0;
        while (numbered.find()) number = Math.max(number, Integer.parseInt(numbered.group(1)));
        if (!text.isEmpty() && !text.endsWith("\n") && !text.endsWith("\r")) text += "\n";
        return text + (number + 1) + ". " + point;
    }

    // Match only an exact generated point or a complete, unambiguous legacy value.
    // Keep punctuation, decimal points and any qualifications outside the matched span.
    private static Matcher findPoint(String text, String point) {
        Matcher matcher = Pattern.compile(POINT_START + "(" + point + ")" + POINT_END).matcher(text);
        return matcher.find() ? matcher : null;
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
