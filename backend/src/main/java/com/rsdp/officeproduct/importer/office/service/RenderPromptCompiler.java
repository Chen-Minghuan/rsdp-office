package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.PromptProtocol;
import java.util.StringJoiner;
import static com.rsdp.officeproduct.importer.office.service.RenderPromptMode.*;

final class RenderPromptCompiler {
    private static final String SINGLE = resource("decor-single-image");
    private static final String PRESERVE = resource("preserve-layout");
    private static final String STRUCTURE = resource("structure");
    private static final String SOLID = resource("solid-wall");
    private static final String CUTAWAY = resource("cutaway-wall");
    private static final String BINDINGS = resource("product-bindings");
    private static final String ORIENTATION = resource("decor-orientation");
    private static final String PRIORITY = resource("priority");
    private static final String OUTPUT = resource("output");
    private static final String ASPECT = resource("openai-aspect");
    private static final String NEGATIVE = resource("negative");

    private RenderPromptCompiler() {}

    static String resource(String name) {
        return PromptResources.load("prompts/render/" + name + ".md").strip().replace("\r\n", "\n");
    }

    static CompiledRenderPrompt compile(RenderPromptContext context) {
        var images = new RenderImagePrompt(context.generationImages());
        images.validate(context);
        var sections = new StringJoiner("\n\n");
        boolean products = !images.boardLabels().isEmpty();
        boolean single = context.mode() == DECOR_SINGLE;
        String task = switch (context.mode()) {
            case DECOR_SINGLE -> SINGLE;
            case DECOR_PRODUCTS -> "润饰装修底图，按实例还原已选商品。";
            case PRESERVE_LAYOUT -> "将固定机位白模写实化，逐件保留排版和独立支撑结构。";
            default -> context.lockCamera() ? "按立体参考的固定构图还原空间。" : "依据现有布局自主构图，真实还原空间。";
        };
        sections.add("【任务】\n" + task + "生成照片级写实的3D室内效果图，不重新规划布局。");
        sections.add("【输入图片职责】\n" + images.description(context));
        sections.add("【不可变约束】\n" + constraints(context, images));
        if (!single) {
            sections.add("【空间与布局事实】\n" + layout(context, images));
            sections.add((products ? "【家具实例与商品绑定】" : "【家具实例】") + "\n" + furniture(context, images, products));
        }
        String priority = PRIORITY.formatted(products ? "、商品绑定与外观" : "", context.policy().decoration() == null ? "" : "、允许的软装");
        sections.add("【可编辑内容及优先级】\n" + priority);
        sections.add("【当前装修风格】\n" + RenderVisualTaskPrompt.style(context));
        if (context.policy().softDecor() != RenderPromptPolicy.SoftDecorPolicy.NONE) {
            sections.add("【本次允许的软装】\n" + RenderVisualTaskPrompt.softDecor(context.policy()));
        }
        if (!context.instructions().isBlank()) sections.add("【用户补充偏好】\n" + context.instructions());
        sections.add("【输出要求】\n" + OUTPUT);
        return finalizePrompt(sections.toString(), context.protocol());
    }

    private static String constraints(RenderPromptContext context, RenderImagePrompt images) {
        String wall = switch (context.policy().frontWall()) {
            case SOLID_FRONT_WALL -> SOLID;
            case CUTAWAY_FRONT_WALL -> CUTAWAY.formatted(images.guide());
        };
        var lines = new StringJoiner("\n").add(STRUCTURE.formatted(context.scene().path("furniture").size())).add(wall);
        if (context.mode() == PRESERVE_LAYOUT) lines.add(PRESERVE.formatted(images.guide()));
        return lines.toString();
    }

    private static String layout(RenderPromptContext context, RenderImagePrompt images) {
        var spatial = context.spatial();
        var lines = new StringJoiner("\n").add(RenderLayoutContext.describeArchitecture(context.physical().facts(), images.guide()));
        if (!spatial.spacingDescription().isBlank()) lines.add(spatial.spacingDescription());
        lines.add("方位按房间平面说明（上为后、下为前，旋转为画布顺时针角度），不等于成图画面方向。");
        lines.add(context.mode() == TECHNICAL ? spatial.prompt(context.automatic(), images).strip() : spatial.layoutDescription(images));
        return lines.toString();
    }

    private static String furniture(RenderPromptContext context, RenderImagePrompt images, boolean products) {
        var text = new StringBuilder("每个F对应一件独立家具，原位生成一次。\n");
        if (products) text.append(BINDINGS).append('\n');
        if (context.decorOrientationPlan()) {
            text.append(ORIENTATION.formatted(images.guide(), images.plan())).append('\n');
            for (var item : context.spatial().furniture()) {
                text.append(item.referenceId()).append('：').append(item.type()).append('，')
                    .append(RenderFurnitureOrientation.from(item.source()).description()).append("。\n");
            }
        }
        boolean technical = context.mode() == TECHNICAL;
        text.append(context.bindings().prompt(technical, images.binding() != null || context.mode() == PRESERVE_LAYOUT));
        if (technical) text.append(RenderProductAppearancePrompt.technical(context.products(), context.bindings(), images));
        else RenderProductAppearancePrompt.appendVisual(text, context.products(), images, context.mode());
        return text.toString().strip();
    }

    private static CompiledRenderPrompt finalizePrompt(String prompt, PromptProtocol protocol) {
        String text = protocol.textAspect() ? prompt + "\n" + ASPECT : prompt;
        if (text.codePointCount(0, text.length()) > protocol.maxCodePoints()) {
            throw new BusinessException("生图提示词超出当前模型长度限制");
        }
        return new CompiledRenderPrompt(text, protocol.negativePrompt() ? NEGATIVE : null);
    }
}
