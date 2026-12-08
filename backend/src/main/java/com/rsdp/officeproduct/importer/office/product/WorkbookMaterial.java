package com.rsdp.officeproduct.importer.office.product;

import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

final class WorkbookMaterial {
    static final Set<String> DESCRIPTION_HEADERS = Set.of(
        "说明", "备注", "描述", "产品说明", "商品说明", "规格说明", "配置说明",
        "产品描述", "商品描述", "remark", "remarks", "description", "notes");
    static final int MAX_DESCRIPTION = 2000;
    static final int MAX_MATERIAL = 128;
    private static final Pattern MATERIAL = Pattern.compile(
        "高密度中纤(?:维)?板?|中密度纤维板|中纤板?|碳晶板|三聚氰胺板|三胺板|多层(?:实木)?板|实木颗粒板|"
            + "刨花板|颗粒板|密度板|胶合板|夹板|实木|木皮|岩板|大理石|石英石|乌金石|不锈钢|钢板|铝合金|亚克力|"
            + "钢化玻璃|玻璃|牛皮|真皮|生态皮|超纤皮|PU皮|网布|布艺|海绵|(?<![a-zA-Z0-9])MDF(?![a-zA-Z0-9])",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern NEGATED = Pattern.compile("(?:非|仿|不含|不是|并非|不使用|不采用|可选|选装)\\s*$");
    private static final Pattern NON_BODY = Pattern.compile("^\\s*(?:色|纹|木纹|茶盘|茶具|拉手|滑轨|插座|饰条配件)");
    private static final Pattern NON_MATERIAL_TERM = Pattern.compile("(?:[^\\s]{0,8}[灰白蓝绿红黄色]|油漆|喷粉|吸塑|石纹|木纹)");
    private static final Set<String> EMPTY = Set.of("-", "—", "/", "未注明", "无", "N/A", "待补充", "待确认", "未知", "不详", "未标注", "未说明", "UNKNOWN", "TBD");
    // Only equivalent names are folded. Wood appearance, veneer and particleboard must not become solid wood.
    private static final Map<String, String> ALIASES = Map.ofEntries(
        Map.entry("MDF", "中密度纤维板"), Map.entry("中纤", "中密度纤维板"),
        Map.entry("中纤板", "中密度纤维板"), Map.entry("中纤维板", "中密度纤维板"),
        Map.entry("颗粒板", "刨花板"), Map.entry("实木颗粒板", "刨花板"),
        Map.entry("PU皮", "PU合成革"), Map.entry("PU革", "PU合成革"));
    private static final Pattern SCOPED = Pattern.compile("^\\s*([^：:]{1,40}(?:款|版|规格)|\\d{3,5}\\s*[xX×*]\\s*\\d{3,5}(?:\\s*[xX×*]\\s*\\d{2,5})?)\\s*[：:](.*)$");

    private WorkbookMaterial() {}

    static String description(String text) {
        String value = text.replaceAll("[\\p{Zs}\\t]+", " ").strip();
        return value.substring(0, Math.min(value.length(), MAX_DESCRIPTION));
    }

    static String explicit(String value) {
        String stripped = value.strip();
        if (EMPTY.contains(stripped.toUpperCase(java.util.Locale.ROOT))) return "";
        if (stripped.length() > MAX_MATERIAL) return stripped;
        var terms = new LinkedHashSet<String>();
        for (String term : stripped.split("[、,，;；+\\n]+")) {
            if (!term.isBlank()) terms.add(normalizeTerm(term));
        }
        return join(terms);
    }

    static String normalizeTerm(String term) {
        String value = term.strip();
        return ALIASES.getOrDefault(value.toUpperCase(java.util.Locale.ROOT), value);
    }

    static String scopedDescription(String description, String variant, String size, String color) {
        String context = ((variant == null ? "" : variant) + " " + (size == null ? "" : size)
            + " " + (color == null ? "" : color)).replaceAll("[xX×*\\s]", "");
        var result = new java.util.ArrayList<String>();
        for (String clause : description.split("[；;\\n]+|[，,。](?=\\s*[^：:，,。;；\\n]{1,40}[：:])")) {
            if (clause.matches(".*(?:可选|选配|任选|或者).*")) continue;
            var scoped = SCOPED.matcher(clause);
            if (!scoped.matches() || context.contains(scoped.group(1).replaceAll("[xX×*\\s]", ""))) result.add(clause);
        }
        return String.join("；", result);
    }

    static String fromDescription(String description) {
        var materials = new LinkedHashSet<String>();
        var matches = MATERIAL.matcher(description);
        while (matches.find()) {
            if (materialContext(description, matches.start(), matches.end())) materials.add(normalizeTerm(matches.group()));
        }
        return join(materials);
    }

    static boolean supportedTerm(String description, String term) {
        if (term.length() < 2 || term.length() > 24 || !term.matches("[\\p{L}\\p{N} /-]+")
                || term.codePoints().noneMatch(Character::isLetter) || NON_MATERIAL_TERM.matcher(term).matches()
                || !(MATERIAL.matcher(term).matches() || term.matches(".*(?:板|木|木皮|皮|革|布|玻璃|金属|钢|铝|石|陶瓷|塑料|藤|海绵)"))) return false;
        for (int index = description.indexOf(term); index >= 0; index = description.indexOf(term, index + 1)) {
            if (materialContext(description, index, index + term.length())) return true;
        }
        return false;
    }

    private static boolean materialContext(String description, int start, int end) {
        var before = description.substring(Math.max(0, start - 6), start);
        var after = description.substring(end, Math.min(description.length(), end + 6));
        return !NEGATED.matcher(before).find() && !NON_BODY.matcher(after).find();
    }

    static String join(Set<String> terms) {
        var result = new StringBuilder();
        for (String term : terms) {
            int length = result.length() + (result.isEmpty() ? 0 : 1) + term.length();
            if (length > MAX_MATERIAL) break;
            if (!result.isEmpty()) result.append('、');
            result.append(term);
        }
        return result.toString();
    }
}
