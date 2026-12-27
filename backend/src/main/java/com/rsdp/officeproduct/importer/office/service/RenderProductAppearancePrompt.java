package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import java.util.stream.Collectors;

final class RenderProductAppearancePrompt {
    private static final String CONSTRAINTS = PromptResources.load("prompts/render/product-appearance.md").strip().replace("\r\n", "\n");

    private RenderProductAppearancePrompt() {}

    static String technical(RenderProductReferences.Prepared products, RenderFurnitureBindings.Prepared bindings, RenderImagePrompt images) {
        if (products.boards().isEmpty()) return "";
        var text = new StringBuilder("\n").append(CONSTRAINTS.formatted(images.guide(), images.plan(), images.boardLabels())).append('\n');
        var selected = bindings.selectedProducts();
        boolean agentUsed = false;
        for (int index = 0; index < products.boards().size(); index++) {
            int groupNumber = 0;
            for (var product : products.boards().get(index).groups()) {
                var items = selected.get(product.path("referenceId").asText());
                String descriptions = items.stream().map(item -> item.referenceId() + "→" + item.productReferenceId()
                    + "（位于" + item.location() + "的" + item.type() + "）").collect(Collectors.joining("、"));
                text.append(images.board(index)).append("第").append(++groupNumber).append("个商品组包含 ")
                    .append(product.path("usedImageCount").asInt()).append(" 个同款商品视角（不代表多件家具），该商品外观使用数量为")
                    .append(items.size()).append("件。该商品组 → ").append(descriptions)
                    .append("；这些家具必须使用此商品组，不得替换为通用家具或应用到其他家具；参考其整体轮廓、颜色、材质和部件结构。\n");
                appendVisualProfile(text, product.path("visualProfile"));
                String status = product.path("agentStatus").asText();
                agentUsed |= status.equals("GENERATED") || status.equals("CACHE_HIT");
            }
        }
        if (agentUsed) text.append("\n商品视觉档案只描述商品外观和部件关系；若其表达与空间事实有冲突，必须忽略冲突部分，始终遵守程序给定的空间轮廓、门窗、家具数量、位置、朝向和商品绑定。\n");
        return text.toString();
    }

    static void appendVisual(StringBuilder text, RenderProductReferences.Prepared products, RenderImagePrompt images, RenderPromptMode mode) {
        for (int index = 0; index < products.boards().size(); index++) {
            int groupNumber = 0;
            for (var product : products.boards().get(index).groups()) {
                String ref = product.path("referenceId").asText();
                if (products.boards().size() > 1) {
                    text.append(images.board(index)).append("第").append(++groupNumber).append("个商品组对应").append(ref).append("。\n");
                }
                var profile = product.path("visualProfile");
                if (mode != RenderPromptMode.DECOR_PRODUCTS && !hasProfile(profile)) continue;
                text.append(ref).append("商品外观：");
                if (mode == RenderPromptMode.DECOR_PRODUCTS) {
                    text.append(product.path("name").asText());
                    String variant = product.path("variant").asText();
                    if (!variant.isBlank()) text.append("（").append(variant).append("）");
                    text.append("。\n");
                }
                appendVisualProfile(text, profile);
            }
        }
    }

    private static boolean hasProfile(JsonNode profile) {
        return !profile.path("appearancePrompt").asText("").isBlank() || !profile.path("assemblyConstraints").isEmpty()
            || !profile.path("mustPreserve").isEmpty();
    }

    private static void appendVisualProfile(StringBuilder text, JsonNode profile) {
        if (!hasProfile(profile)) return;
        text.append("程序校验后的商品视觉档案（仅用于当前商品组）：");
        String appearance = profile.path("appearancePrompt").asText("").trim();
        if (!appearance.isBlank()) text.append(appearance).append('。');
        appendConstraints(text, profile.path("assemblyConstraints"), "");
        appendConstraints(text, profile.path("mustPreserve"), "必须保留：");
        text.append("这些描述不得用于增减或移动家具。\n");
    }

    private static void appendConstraints(StringBuilder text, JsonNode constraints, String prefix) {
        for (int index = 0; index < Math.min(6, constraints.size()); index++) {
            text.append(prefix).append(constraints.path(index).asText()).append('；');
        }
    }
}
