package com.rsdp.officeproduct.importer.office.service;

import java.util.StringJoiner;
import static com.rsdp.officeproduct.importer.office.service.RenderPromptCompiler.resource;

final class RenderVisualTaskPrompt {
    private static final String STYLE_SLATE = resource("decor-style-slate");
    private static final String STYLE_OAK = resource("decor-style-oak");
    private static final String STYLE_CONSTRAINTS = resource("decor-style-constraints");
    private static final String KEEP_FINISHES = resource("decor-keep-finishes");
    private static final String PLANT = resource("decor-plant");
    private static final String WALL_ACCENT = resource("decor-wall-accent");
    private static final String LINEAR_LIGHTS = resource("decor-linear-lights");
    private static final String SOFT_DECOR_CONSTRAINTS = resource("decor-soft-constraints");
    private RenderVisualTaskPrompt() {}

    static String style(RenderPromptContext context) {
        var policy = context.policy();
        String room = context.scene().path("zone").path("name").asText("");
        String space = room.isBlank() ? "" : "当前空间为「" + room + "」。";
        return space + switch (policy.finish()) {
            case AUTO_DESIGN -> context.automatic() ? "根据空间用途及允许的偏好自行选择装修风格、墙地材质、配色和照明。"
                : "风格：" + context.style().strip() + "。采用自然柔和的光照。";
            case KEEP_FINISHES -> KEEP_FINISHES.formatted("oak".equals(policy.decoration().theme()) ? "暖木自然" : "浅灰商务");
            case APPLY_THEME -> STYLE_CONSTRAINTS + "\n" + ("oak".equals(policy.decoration().theme()) ? STYLE_OAK : STYLE_SLATE);
        };
    }

    static String softDecor(RenderPromptPolicy policy) {
        var selection = policy.decoration();
        var allowed = new StringJoiner("、").setEmptyValue("无");
        var excluded = new StringJoiner("、").setEmptyValue("无");
        (selection.plant() ? allowed : excluded).add("绿植");
        (selection.wallAccent() ? allowed : excluded).add("墙饰");
        (selection.linearLights() ? allowed : excluded).add("线性灯");
        var lines = new StringJoiner("\n").add("勾选：" + allowed + "。未勾选：" + excluded + "。").add(SOFT_DECOR_CONSTRAINTS);
        if (!selection.plant() && !selection.wallAccent() && !selection.linearLights()) {
            lines.add("本次禁止新增任何软装。");
        } else if (policy.softDecor() == RenderPromptPolicy.SoftDecorPolicy.KEEP_EXISTING) {
            lines.add("仅润饰底图中已有的勾选项，底图缺失的项目不得补画。");
        } else {
            lines.add("优先强化已有勾选项；未呈现的勾选项仅在空间允许时少量补充，空间不足时省略。");
            if (selection.plant()) lines.add(PLANT);
            if (selection.wallAccent()) lines.add(WALL_ACCENT);
            if (selection.linearLights()) lines.add(LINEAR_LIGHTS);
        }
        return lines.toString();
    }
}
