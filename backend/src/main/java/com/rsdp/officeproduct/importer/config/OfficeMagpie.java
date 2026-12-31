package com.rsdp.officeproduct.importer.config;

import java.util.Set;

/** Test overlay keeps business model IDs stable and substitutes the wire model only on this endpoint. */
public final class OfficeMagpie {
    private OfficeMagpie() {}
    public static final String BASE = "https://magpie-office.internal:8443/v1";
    public static final Set<String> BUSINESS_GROUPS = Set.of(
        "group/office-bundle-nb3",
        "group/office-bundle-h3",
        "group/office-bundle-h3-fast",
        "group/office-bundle-qwen",
        "group/office-bundle-qwen-pro",
        "group/office-drawing",
        "group/office-drawing-neon",
        "group/office-drawing-sol",
        "group/office-drawing-astra",
        "group/office-zone",
        "group/office-zone-neon",
        "group/office-zone-sol",
        "group/office-zone-astra",
        "group/office-zone-vision",
        "group/office-layout",
        "group/office-layout-hydrogen",
        "group/office-audit",
        "group/office-product-understanding",
        "group/office-product-import",
        "group/office-requirements",
        "group/office-decisions",
        "group/office-space",
        "group/office-ocr",
        "group/office-render-nb3",
        "group/office-render-h3",
        "group/office-render-h3-fast",
        "group/office-render-qwen",
        "group/office-render-qwen-pro",
        "group/office-embedding"
    );

    public static boolean enabled(String baseUrl) {
        return BASE.equals(baseUrl) || (BASE + "/").equals(baseUrl);
    }

    public static String model(String baseUrl, String directModel, String groupName) {
        if (!enabled(baseUrl)) return directModel;
        String group = "group/" + groupName;
        if (!BUSINESS_GROUPS.contains(group)) throw new IllegalArgumentException("未知的 Office 模型路由组");
        return group;
    }
}
