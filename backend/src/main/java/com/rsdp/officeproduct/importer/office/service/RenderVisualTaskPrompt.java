package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;

/** Compiles the same validated scene facts into a short visual editing task for the controlled B/C/D arms. */
final class RenderVisualTaskPrompt {
    private static final String ORIENTATION = PromptResources.load("prompts/render/decor-orientation.md").strip();
    private static final String PLANT = PromptResources.load("prompts/render/decor-plant.md").strip();
    private static final String WALL_ACCENT = PromptResources.load("prompts/render/decor-wall-accent.md").strip();
    private static final String LINEAR_LIGHTS = PromptResources.load("prompts/render/decor-linear-lights.md").strip();
    private static final String SOFT_DECOR_CONSTRAINTS = PromptResources.load("prompts/render/decor-soft-constraints.md").strip();
    private RenderVisualTaskPrompt() {}
    static String build(RenderPromptContext context, RenderImagePrompt images) {
        var spatial = context.spatial();
        var mode = context.mode();
        var text = new StringBuilder(images.visualDescription(context.lockCamera()));
        if(mode == RenderPromptMode.DECOR_PRODUCTS) text.append("将").append(images.guide()).append("的装修底图润饰为写实效果图。保持墙地饰面以及图中已有绿植、墙饰和灯具的位置。淡化的前侧墙是剖视表达，保留剖视。商品参考板的外观仅应用于下文绑定的家具实例。\n");
        else text.append("商品参考图不提供家具数量、摆放位置或房间设计。将当前白模忠实转换为照片级写实的3D室内效果图，应用指定商品外观，但不重新设计房间。\n");
        text.append("场景严格保持").append(spatial.furniture().size()).append("件家具，不得新增、删除、复制或重新排列。\n");
        if (context.decorOrientationPlan()) {
            text.append(ORIENTATION.formatted(images.guide(), images.binding(), images.boardLabels(), images.plan())).append('\n');
            for (var item : spatial.furniture()) {
                text.append(item.referenceId()).append('：').append(item.type()).append('，')
                    .append(RenderFurnitureOrientation.from(item.source()).description()).append("。\n");
            }
        }
        if(!spatial.spacingDescription().isBlank())text.append(spatial.spacingDescription()).append('\n');
        appendProducts(text, context.bindings(), mode == RenderPromptMode.DECOR_PRODUCTS || mode == RenderPromptMode.PRESERVE_LAYOUT);
        appendLayout(text,spatial);
        text.append("保持所有家具原来的位置、朝向、尺寸比例、排列顺序和间距，");
        text.append(context.lockCamera()?"保持房间轮廓和门窗，沿用" + images.guide() + "的机位、观察方向、投影和取景范围。保留近侧短墙与墙角转折，让近侧墙后的家具按真实遮挡关系显示。\n":"保持房间轮廓和门窗。\n");
        text.append(RenderLayoutContext.describeArchitecture(context.physical().facts(), images.guide())).append('\n');
        RenderProductAppearancePrompt.appendVisual(text, context.products(), images, mode);
        if(mode == RenderPromptMode.DECOR_PRODUCTS) text.append("沿用装修底图的风格，优化自然光照、接触阴影和材质细节。依商品板保留各款的桌腿、柜体数量和位置。即使颜色相近，也须按").append(images.binding()).append("的实例编号区分款式。\n");
        else if(context.automatic() && mode.fixedScene())text.append("空间为「").append(context.scene().path("zone").path("name").asText()).append("」。根据空间用途和可选偏好选择材质、色彩和自然光照，保持").append(images.guide()).append("的相机和构图。\n");
        else if(context.automatic())text.append(RenderPreviewScene.automaticDirection(context.scene()));
        else text.append("只补充真实材质、自然光照、合理接触阴影和墙地面质感。风格：").append(context.style().trim()).append("。\n");
        var softDecor = context.softDecor();
        if (softDecor != null) {
            text.append("【软装设计要求】\n");
            if (softDecor.plant()) text.append(PLANT).append('\n');
            if (softDecor.wallAccent()) text.append(WALL_ACCENT).append('\n');
            if (softDecor.linearLights()) text.append(LINEAR_LIGHTS).append('\n');
            text.append(SOFT_DECOR_CONSTRAINTS).append('\n');
        }
        if(!context.instructions().isBlank())text.append("用户补充偏好仅用于视觉表现，不得覆盖空间、家具和相机约束：").append(context.instructions().trim()).append("。\n");
        text.append("最终只输出一个完整室内场景，不输出F/P编号、文字、标注线、平面图、商品板、拼贴或分栏。\n");
        return text.toString();
    }
    private static void appendProducts(StringBuilder text,RenderFurnitureBindings.Prepared bindings,boolean useImageLabels) {
        bindings.selectedProducts().forEach((product,items)->text.append(product).append("外观使用数量为").append(items.size()).append("件，仅应用于")
            .append(String.join("、",items.stream().map(item->item.referenceId()+"（"+(useImageLabels?"":item.location()+"的")+item.type()+"）").toList())).append("。\n"));
        for(var item:bindings.items()) if(!item.selected()) {
            text.append(item.referenceId()).append("（");
            if(!useImageLabels) text.append(item.location()).append("的");
            text.append(item.type())
                .append("）未选款，保留中性色的通用外观，不得套用其他实例的商品外观。\n");
        }
    }
    private static void appendLayout(StringBuilder text,RenderSpatialControl.Prepared spatial) {
        boolean structured=false;
        for(JsonNode fact:spatial.manifest().path("layoutSemantics")) {
            String kind=fact.path("kind").asText();
            if(kind.equals("TWO_ROWS")) { text.append("两侧座椅组成两条彼此相对的直线排，不得改为交错、弧形或散乱布局。\n");structured=true; }
            if(kind.equals("SIDE_ROW")) {
                text.append(fact.path("primaryType").asText("主体家具")).append(fact.path("side").asText("一侧")).append("的")
                    .append(fact.path("count").asInt()).append("把座椅组成直线一排，并与主体长边平行");
                text.append("。\n");structured=true;
            }
            if(kind.equals("HEAD_SEAT")) {
                text.append(fact.path("primaryType").asText("主体家具")).append(fact.path("direction").asText()).append("端部1把座椅");
                text.append("，保持端部居中，不得挪到侧排或桌角。\n");structured=true;
            }
        }
        if(!structured)text.append(RenderLayoutSemantics.fallback("参考图")).append('\n');
    }
}
