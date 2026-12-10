package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;

import java.util.List;
import java.util.Locale;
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
    private static final Pattern STAFF_DESK = Pattern.compile(String.join("|", STAFF_DESK_NAMES)
        + "|" + String.join("|", WORKSTATION_NAMES));

    private CatalogKeyword() {}

    public static boolean isStaffDeskQuery(String search) {
        return search != null && (STAFF_DESK_NAMES.contains(search.strip())
            || "职员工位".equals(search.strip()) || "员工工位".equals(search.strip()));
    }

    /** Fixed catalog terms only. No user input is interpreted as a regular expression. */
    public static String aliasPattern(String search) {
        return isStaffDeskQuery(search) ? STAFF_DESK.pattern() : null;
    }

    static Predicate<ProductListItemDto> matches(String search) {
        String term = search.toLowerCase(Locale.ROOT);
        boolean expand = isStaffDeskQuery(term);
        return row -> term.isEmpty() || Stream.of(row.getProductName(), row.getRspuCode(), row.getExternalCode(), row.getRspuId())
            .anyMatch(value -> value != null && value.toLowerCase(Locale.ROOT).contains(term))
            || expand && (containsDeskName(row.getProductName()) || row.getCategoryPath() != null
                && row.getCategoryPath().stream().anyMatch(CatalogKeyword::containsDeskName));
    }

    private static boolean containsDeskName(String value) {
        return value != null && STAFF_DESK.matcher(value).find();
    }
}
