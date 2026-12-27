package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageReference;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
        boolean valid = switch (context.mode()) {
            case TECHNICAL -> roles.equals(Set.of(CLEAN_GUIDE, CLEAN_PLAN));
            case CONCISE -> roles.equals(Set.of(CLEAN_GUIDE)) || roles.equals(Set.of(CLEAN_GUIDE, CLEAN_PLAN));
            case FIXED_SCENE -> (roles.contains(THREE_SCENE) ^ roles.contains(CLEAN_GUIDE))
                && Set.of(THREE_SCENE, CLEAN_GUIDE, SEMANTIC_PLAN).containsAll(roles);
            case PRESERVE_LAYOUT -> roles.equals(Set.of(THREE_SCENE, INSTANCE_LAYOUT_GUIDE));
            case DECOR_SINGLE -> roles.equals(Set.of(DECORATED_THREE_SCENE)) && boards.isEmpty();
            case DECOR_PRODUCTS -> !boards.isEmpty() && roles.equals(context.decorOrientationPlan()
                ? Set.of(DECORATED_THREE_SCENE, FURNITURE_BINDING_GUIDE, SEMANTIC_PLAN)
                : Set.of(DECORATED_THREE_SCENE, FURNITURE_BINDING_GUIDE));
        };
        if (!valid) throw invalid();
        if (context.mode() == RenderPromptMode.DECOR_SINGLE) return;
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

    String technicalDescription(boolean automatic) {
        if (automatic) return guide() + "提供房间立体结构，" + plan() + "提供家具位置、数量、朝向、占地和通道关系。参考图用于核对空间，成图采用自行选定的摄影机位。F/P编号仅表示家具及其外观映射。";
        return TECHNICAL.formatted(guide(), plan());
    }

    String visualDescription(boolean lockCamera) {
        var text = new StringBuilder(guide()).append(lockCamera ? "决定最终相机、房间结构和立体布局。" : "提供房间结构和家具的立体布局。");
        if (labels.containsKey(INSTANCE_LAYOUT_GUIDE)) {
            text.append(INSTANCE.formatted(guide(), labels.get(INSTANCE_LAYOUT_GUIDE)));
            if (!boards.isEmpty()) text.append("逐个把").append(boardLabels()).append("的指定款式覆盖到").append(guide()).append("中原有家具的投影上，");
            text.append("保留原桌面完整长度和支撑。\n");
        } else if (binding() != null) {
            text.append("%2$s与%1$s使用相同机位，F编号标在%1$s所对应的家具上。先用%2$s定位每件家具，再按%3$s和下文的F/P关系还原款式。编号只用于定位。\n"
                .formatted(guide(), binding(), boardLabels()));
        } else if (plan() != null) {
            text.append(plan()).append(labels.containsKey(SEMANTIC_PLAN) ? "是平面实例图，补充确认F编号、数量、地面排列和朝向。\n" : "用于核对家具数量和地面排列。\n");
        }
        for (String board : boards.values()) text.append(board).append("为商品参考板，只提供指定实例的商品外观。\n");
        return text.toString();
    }
}
