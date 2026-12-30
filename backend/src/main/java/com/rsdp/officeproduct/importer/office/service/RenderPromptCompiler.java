package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.prompt.PromptBundle;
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
    private static final PromptBundle TEXT = new PromptBundle("prompts/render/render-text.properties");

    private RenderPromptCompiler() {}

    static String text(String key, Object... parameters) {
        return TEXT.get(key, parameters);
    }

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
            case DECOR_PRODUCTS -> text("task.decorProducts");
            case PRESERVE_LAYOUT -> text("task.preserveLayout");
            default -> context.lockCamera() ? text("task.fixedCamera") : text("task.autoCamera");
        };
        sections.add("【任务】\n" + task + text("task.suffix"));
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
        lines.add(text("layout.orientation"));
        lines.add(context.mode() == TECHNICAL ? spatial.prompt(context.automatic(), images).strip() : spatial.layoutDescription(images));
        return lines.toString();
    }

    private static String furniture(RenderPromptContext context, RenderImagePrompt images, boolean products) {
        var text = new StringBuilder(text("furniture.instances"));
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
