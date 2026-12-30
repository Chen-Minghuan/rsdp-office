package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import java.util.stream.Collectors;
import static com.rsdp.officeproduct.importer.office.service.RenderPromptCompiler.text;

final class RenderProductAppearancePrompt {
    private static final String CONSTRAINTS = PromptResources.load("prompts/render/product-appearance.md").strip().replace("\r\n", "\n");

    private RenderProductAppearancePrompt() {}

    static String technical(RenderProductReferences.Prepared products, RenderFurnitureBindings.Prepared bindings, RenderImagePrompt images) {
        if (products.boards().isEmpty()) return "";
        var text = new StringBuilder(CONSTRAINTS).append('\n');
        var selected = bindings.selectedProducts();
        boolean agentUsed = false;
        for (int index = 0; index < products.boards().size(); index++) {
            int groupNumber = 0;
            for (var product : products.boards().get(index).groups()) {
                var items = selected.get(product.path("referenceId").asText());
                String descriptions = items.stream().map(item -> item.referenceId() + "→" + item.productReferenceId()
                    + "（位于" + item.location() + "的" + item.type() + "）").collect(Collectors.joining("、"));
                text.append(text("product.technicalGroup", images.board(index), ++groupNumber,
                    product.path("usedImageCount").asInt(), items.size(), descriptions));
                appendVisualProfile(text, product.path("visualProfile"));
                String status = product.path("agentStatus").asText();
                agentUsed |= status.equals("GENERATED") || status.equals("CACHE_HIT");
            }
        }
        if (agentUsed) text.append(text("product.agentProfile"));
        return text.toString();
    }

    static void appendVisual(StringBuilder text, RenderProductReferences.Prepared products, RenderImagePrompt images, RenderPromptMode mode) {
        for (int index = 0; index < products.boards().size(); index++) {
            int groupNumber = 0;
            for (var product : products.boards().get(index).groups()) {
                String ref = product.path("referenceId").asText();
                if (products.boards().size() > 1) {
                    text.append(text("product.groupRef", images.board(index), ++groupNumber, ref));
                }
                var profile = product.path("visualProfile");
                boolean named = mode == RenderPromptMode.DECOR_PRODUCTS && !product.path("name").asText("").isBlank();
                if (!named && !hasProfile(profile)) continue;
                text.append(text("product.appearance", ref));
                if (named) {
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
        text.append(text("product.profileHeader"));
        String appearance = profile.path("appearancePrompt").asText("").trim();
        if (!appearance.isBlank()) text.append(appearance).append('。');
        appendConstraints(text, profile.path("assemblyConstraints"), "");
        appendConstraints(text, profile.path("mustPreserve"), text("product.mustPreserve"));
        text.append(text("product.profileFooter"));
    }

    private static void appendConstraints(StringBuilder text, JsonNode constraints, String prefix) {
        for (int index = 0; index < Math.min(6, constraints.size()); index++) {
            text.append(prefix).append(constraints.path(index).asText()).append('；');
        }
    }
}
