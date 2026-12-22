package com.rsdp.officeproduct.importer.service.spatial;

import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** 功能分区固定五类编码与名称校验；自定义功能分区沿用 CUSTOM:名称 编码。 */
public final class SpaceFunctionalZones {
    public static final String CUSTOM_PREFIX = "CUSTOM:";
    public static final String OFFICE = "FUNC:OFFICE";
    public static final String MEETING = "FUNC:MEETING";
    public static final String RECEPTION = "FUNC:RECEPTION";
    public static final String LOGISTICS = "FUNC:LOGISTICS";
    public static final String OTHER = "FUNC:OTHER";

    public static final Map<String, String> CODE_LABELS = new LinkedHashMap<>();
    public static final Map<String, String> LABEL_CODES = new LinkedHashMap<>();
    public static final List<String> BUILTIN_NAMES;
    public static final Set<String> BUILTIN_CODES;

    static {
        CODE_LABELS.put(OFFICE, "办公区");
        CODE_LABELS.put(MEETING, "会议区");
        CODE_LABELS.put(RECEPTION, "接待区");
        CODE_LABELS.put(LOGISTICS, "后勤区");
        CODE_LABELS.put(OTHER, "其他区");
        CODE_LABELS.forEach((code, label) -> LABEL_CODES.put(label, code));
        BUILTIN_NAMES = List.copyOf(LABEL_CODES.keySet());
        BUILTIN_CODES = Set.copyOf(CODE_LABELS.keySet());
    }

    private SpaceFunctionalZones() {}

    public static boolean isBuiltinName(String raw) {
        return raw != null && LABEL_CODES.containsKey(raw.strip());
    }

    public static boolean isBuiltinCode(String raw) {
        return raw != null && BUILTIN_CODES.contains(raw.strip());
    }

    /** 接受内置中文名、内置编码或 CUSTOM:自定义名称；其它值返回 null。 */
    public static String normalize(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String value = raw.strip();
        if (BUILTIN_CODES.contains(value)) return value;
        String mapped = LABEL_CODES.get(value);
        if (mapped != null) return mapped;
        return value.startsWith(CUSTOM_PREFIX) ? customCode(value.substring(CUSTOM_PREFIX.length())) : null;
    }

    public static void applyToCanvas(ObjectNode zone, String code, String generation) {
        zone.put("displayCategory", code);
        if (generation == null) zone.remove("displayCategoryGeneration");
        else zone.put("displayCategoryGeneration", generation);
    }

    public static String customCode(String rawName) {
        String name = rawName == null ? "" : rawName.strip();
        if (name.isEmpty() || name.codePointCount(0, name.length()) > 40
            || name.codePoints().anyMatch(Character::isISOControl) || isBuiltinName(name)) return null;
        return CUSTOM_PREFIX + name;
    }
}
