package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/** Only whole category queries expand. Model numbers and qualified product names stay literal. */
public final class CatalogKeyword {
    public static final List<String> STAFF_DESK_NAMES = List.of(
        "职员桌", "职员台", "员工桌", "员工台", "职员直线桌", "职员办公桌", "员工办公桌",
        "职员工作桌", "员工工作桌");
    public static final List<String> WORKSTATION_NAMES = List.of(
        "职员工位", "员工工位", "工位桌", "屏风卡位", "屏风工作位", "屏风桌", "办公工位");
    public static final List<String> EXECUTIVE_DESK_NAMES = List.of(
        "高管桌", "高管台", "高管直线桌", "高管办公桌", "大班桌", "大班台", "老板桌");
    public static final List<String> MANAGER_DESK_NAMES = List.of("主管桌", "主管台", "主管直线桌", "主管办公桌");
    public static final List<String> PRESIDENT_DESK_NAMES = List.of("总裁桌", "总裁台", "总裁办公桌");

    private static final Map<String, Pattern> ALIASES = buildAliases();

    private CatalogKeyword() {}

    private static Map<String, Pattern> buildAliases() {
        Map<String, Pattern> aliases = new HashMap<>();
        Pattern staff = Pattern.compile(String.join("|", STAFF_DESK_NAMES) + "|" + String.join("|", WORKSTATION_NAMES));
        Stream.concat(STAFF_DESK_NAMES.stream(), Stream.of("职员工位", "员工工位"))
            .forEach(name -> aliases.put(name, staff));
        for (var names : List.of(EXECUTIVE_DESK_NAMES, MANAGER_DESK_NAMES, PRESIDENT_DESK_NAMES)) {
            Pattern pattern = Pattern.compile(String.join("|", names));
            names.forEach(name -> aliases.put(name, pattern));
        }
        return Map.copyOf(aliases);
    }

    /** Fixed catalog terms only. No user input is interpreted as a regular expression. */
    private static Pattern aliasesFor(String search) {
        return search == null ? null : ALIASES.get(search.strip());
    }

    public static boolean hasAliases(String search) {
        return aliasesFor(search) != null;
    }

    public static String aliasPattern(String search) {
        Pattern aliases = aliasesFor(search);
        return aliases == null ? null : aliases.pattern();
    }

    static Predicate<ProductListItemDto> matches(String search) {
        String term = search.toLowerCase(Locale.ROOT);
        Pattern aliases = aliasesFor(term);
        return row -> term.isEmpty() || Stream.of(row.getProductName(), row.getRspuCode(), row.getExternalCode(), row.getRspuId())
            .anyMatch(value -> value != null && value.toLowerCase(Locale.ROOT).contains(term))
            || aliases != null && (containsAlias(row.getProductName(), aliases) || row.getCategoryPath() != null
                && row.getCategoryPath().stream().anyMatch(value -> containsAlias(value, aliases)));
    }

    private static boolean containsAlias(String value, Pattern aliases) {
        return value != null && aliases.matcher(value).find();
    }
}
