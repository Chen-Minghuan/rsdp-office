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
        if (context.mode() == RenderPromptMode.DECOR_SINGLE) return guide() + "是唯一的装修底图，以图中空间、示意家具和已有软装为准。";
        var text = new StringBuilder();
        if (context.mode() == RenderPromptMode.TECHNICAL) text.append(TECHNICAL.formatted(guide(), plan()));
        else if (binding() != null) text.append(guide()).append("为装修底图，提供房间结构、家具投影和已有软装位置。");
        else text.append(guide()).append("提供房间结构和家具的立体布局。");
        if (labels.containsKey(INSTANCE_LAYOUT_GUIDE)) {
            text.append(INSTANCE.formatted(guide(), labels.get(INSTANCE_LAYOUT_GUIDE)));
            if (!boards.isEmpty()) text.append("逐个把").append(boardLabels()).append("的指定款式覆盖到").append(guide()).append("中原有家具的投影上。");
        } else if (binding() != null) {
            text.append(binding()).append("与").append(guide()).append("使用相同机位，按").append(binding()).append("的实例编号定位家具并区分款式。");
        } else if (plan() != null && context.mode() != RenderPromptMode.TECHNICAL) {
            text.append(plan()).append(labels.containsKey(SEMANTIC_PLAN) ? "是平面实例图，核对F编号、数量和地面排列。" : "是无编号平面图，核对家具数量和地面排列。");
        }
        if (binding() == null && (plan() != null || labels.containsKey(INSTANCE_LAYOUT_GUIDE))) {
            text.append("平面方向标记仅表示布局旋转，不指定家具正面、坐人侧或柜门开启侧。");
        }
        if (!boards.isEmpty()) text.append('\n').append(boardLabels()).append("为商品参考板，只提供对应P商品的外观，不决定数量、位置、机位或摆放朝向。");
        if (context.decorOrientationPlan()) text.append('\n').append(plan()).append("是当前空间的俯视平面核对图，按相同F编号逐件对应").append(binding())
            .append("，确定地面位置、实际使用朝向和相互关系。").append(boardLabels()).append("中的商品拍摄角度不代表摆放朝向。");
        return text.toString();
    }
}
