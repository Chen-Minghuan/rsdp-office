package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.PromptProtocol;

final class RenderPromptCompiler {
    private static final String DECOR = PromptResources.load("prompts/render/decor-single-image.md").strip();
    private static final String PRESERVE = PromptResources.load("prompts/render/preserve-layout.md").strip();
    private static final String ASPECT = PromptResources.load("prompts/render/openai-aspect.md").strip();
    private static final String NEGATIVE = PromptResources.load("prompts/render/negative.md").strip();

    private RenderPromptCompiler() {}

    static CompiledRenderPrompt compile(RenderPromptContext context) {
        var images = new RenderImagePrompt(context.generationImages());
        images.validate(context);
        String prompt = switch (context.mode()) {
            case TECHNICAL -> technicalPrompt(context, images);
            case CONCISE, FIXED_SCENE, DECOR_PRODUCTS -> RenderVisualTaskPrompt.build(context, images);
            case PRESERVE_LAYOUT -> PRESERVE.formatted(images.guide()) + "\n" + RenderVisualTaskPrompt.build(context, images);
            case DECOR_SINGLE -> decorationPrompt(context);
        };
        return finalizePrompt(prompt, context.protocol());
    }

    private static String technicalPrompt(RenderPromptContext context, RenderImagePrompt images) {
        String spacing = context.spatial().spacingDescription();
        return (spacing.isBlank() ? "" : spacing + "\n")
            + RenderPreviewScene.prompt(context.scene(), context.style(), context.view(), context.instructions(), images)
            + context.bindings().prompt(images)
            + RenderLayoutContext.describe(context.physical().facts(), images.guide())
            + context.spatial().prompt(context.automatic(), images)
            + RenderProductAppearancePrompt.technical(context.products(), context.bindings(), images);
    }

    private static String decorationPrompt(RenderPromptContext context) {
        String prompt = DECOR.formatted(context.scene().path("furniture").size());
        return context.instructions().isBlank() ? prompt : prompt + "\n仅在符合上述约束时采纳补充偏好：" + context.instructions().strip();
    }

    private static CompiledRenderPrompt finalizePrompt(String prompt, PromptProtocol protocol) {
        if (prompt.isBlank()) throw new BusinessException("生图提示词不能为空");
        String text = protocol.textAspect() ? prompt.strip() + "\n" + ASPECT : prompt;
        if (text.codePointCount(0, text.length()) > protocol.maxCodePoints()) {
            throw new BusinessException("生图提示词超出当前模型长度限制");
        }
        return new CompiledRenderPrompt(text, protocol.negativePrompt() ? NEGATIVE : null);
    }
}
