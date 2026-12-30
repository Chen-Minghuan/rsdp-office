package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageReference;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.EnumSet;
import static com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole.*;
import static com.rsdp.officeproduct.importer.office.service.RenderPromptCompiler.text;

final class RenderImagePrompt {
    private static final String INSTANCE = PromptResources.load("prompts/render/instance-guide.md").strip();
    private static final String TECHNICAL = PromptResources.load("prompts/render/technical-guide.md").strip();
    private final Map<ImageRole, String> labels = new EnumMap<>(ImageRole.class);
    private final Map<Integer, String> boards = new LinkedHashMap<>();

    RenderImagePrompt(List<ImageReference> references) {
        int number = 0;
        for (var image : references) {
            if (image.number() != ++number) throw invalid();
            if (image.role() == PRODUCT_BOARD) {
                if (image.boardIndex() < 0 || boards.put(image.boardIndex(), image.label()) != null) throw invalid();
            } else if (labels.put(image.role(), image.label()) != null) throw invalid();
        }
    }

    void validate(RenderPromptContext context) {
        var roles = labels.keySet();
        var policy = context.policy();
        boolean captured = roles.contains(THREE_SCENE) || roles.contains(DECORATED_THREE_SCENE);
        boolean includePlan = roles.contains(INSTANCE_LAYOUT_GUIDE) || roles.contains(CLEAN_PLAN)
            || context.mode() == RenderPromptMode.FIXED_SCENE && roles.contains(SEMANTIC_PLAN);
        if (!policy.equals(RenderPromptPolicy.resolve(context.mode(), context.view(), captured, includePlan,
            policy.decoration(), context.decorOrientationPlan()))) throw invalid();
        var expected = EnumSet.of(policy.guideRole());
        if (policy.planRole() != null) expected.add(policy.planRole());
        if (context.mode() == RenderPromptMode.DECOR_PRODUCTS) {
            if (boards.isEmpty()) throw invalid();
            expected.add(FURNITURE_BINDING_GUIDE);
        }
        if (!roles.equals(expected)) throw invalid();
        if (context.mode() == RenderPromptMode.DECOR_SINGLE) {
            if (!boards.isEmpty()) throw invalid();
            return;
        }
        var products = context.products().boards();
        if (boards.size() != products.size()) throw invalid();
        var selected = context.bindings().selectedProducts();
        for (int index = 0; index < products.size(); index++) {
            var groups = products.get(index).groups();
            if (!boards.containsKey(index) || groups.isEmpty()) throw invalid();
            for (var group : groups) {
                var items = selected.remove(group.path("referenceId").asText());
                if (items == null || !items.getFirst().productId().equals(group.path("productId").asText())
                    || group.path("usedImageCount").asInt() < 1) throw invalid();
            }
        }
        if (!selected.isEmpty()) throw invalid();
    }

    private static BusinessException invalid() { return new BusinessException("生图参考图角色或商品板映射与生成方式不一致"); }

    String guide() {
        return labels.getOrDefault(CLEAN_GUIDE, labels.getOrDefault(THREE_SCENE, labels.get(DECORATED_THREE_SCENE)));
    }
    String plan() { return labels.getOrDefault(CLEAN_PLAN, labels.get(SEMANTIC_PLAN)); }
    String binding() { return labels.get(FURNITURE_BINDING_GUIDE); }
    String board(int index) { return boards.get(index); }
    String boardLabels() { return String.join("、", boards.values()); }

    String description(RenderPromptContext context) {
        if (context.mode() == RenderPromptMode.DECOR_SINGLE) return text("image.single", guide());
        var text = new StringBuilder();
        if (context.mode() == RenderPromptMode.TECHNICAL) text.append(TECHNICAL.formatted(guide(), plan()));
        else if (binding() != null) text.append(text("image.decorGuide", guide()));
        else text.append(text("image.threeGuide", guide()));
        if (labels.containsKey(INSTANCE_LAYOUT_GUIDE)) {
            text.append(INSTANCE.formatted(guide(), labels.get(INSTANCE_LAYOUT_GUIDE)));
            if (!boards.isEmpty()) text.append(text("image.boardOverlay", boardLabels(), guide()));
        } else if (binding() != null) {
            text.append(text("image.bindingGuide", binding(), guide(), binding()));
        } else if (plan() != null && context.mode() != RenderPromptMode.TECHNICAL) {
            text.append(text(labels.containsKey(SEMANTIC_PLAN) ? "image.semanticPlan" : "image.cleanPlan", plan()));
        }
        if (binding() == null && (plan() != null || labels.containsKey(INSTANCE_LAYOUT_GUIDE))) {
            text.append(text("image.planRotation"));
        }
        if (!boards.isEmpty()) text.append('\n').append(text("image.productBoards", boardLabels()));
        if (context.decorOrientationPlan()) text.append('\n').append(text("image.orientationPlan", plan(), binding(), boardLabels()));
        return text.toString();
    }
}
