package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Extension;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;

final class RenderGenerationPolicy {
    private RenderGenerationPolicy() {}

    record Plan(RenderGenerationOptions options, RenderPromptMode mode, RenderPromptPolicy policy) {
        boolean sceneReference() { return mode.fixedScene(); }
        boolean decorOrientationPlan() { return policy.decorOrientationPlan(); }

        GenerationParameters parameters() {
            return new GenerationParameters(options.promptExtend(), options.seed());
        }

        ObjectNode manifest(RenderImageModel.Settings settings) {
            var generation = options.manifest();
            if (settings.sampleGroup() != null) generation.put("sampleGroup", settings.sampleGroup());
            if (settings.option().capabilities().promptExtend() == Extension.AUTOMATIC) {
                generation.put("promptExtendMode", "automatic");
            }
            if (sceneReference()) generation.put("planHasInstanceLabels", true);
            generation.put("promptVersion", switch (mode) {
                case TECHNICAL -> "technical-v11-structured";
                case CONCISE -> "visual-task-v3-structured";
                case FIXED_SCENE -> "fixed-scene-v3-structured";
                case PRESERVE_LAYOUT -> "preserve-layout-v2-structured";
                case DECOR_PRODUCTS -> decorOrientationPlan() ? "decor-orientation-v4-structured" : "decor-products-v2-structured";
                case DECOR_SINGLE -> throw new IllegalStateException("单图装修不使用实验参数");
            });
            return generation;
        }
    }

    static RenderGenerationOptions requested(RenderPreviewRequest request) {
        var options = RenderGenerationOptions.from(request.getPromptMode(), request.getReferenceMode(),
            request.getPromptExtend(), request.getSeed(), request.getSampleIndex());
        if (request.getSceneReference() != null && request.getSceneReference().labelPoints() != null) {
            if (request.getDecoration() == null || request.isPreserveLayout() || !options.concise() || options.includePlan()) {
                throw new BusinessException("自定义视角标签定位仅支持装修底图＋已选商品生成方式");
            }
            RenderSceneReference.requireValidLabelPointValues(request.getSceneReference().labelPoints());
        }
        return options;
    }

    static Plan resolve(RenderImageModel model, RenderPreviewRequest request, RenderGenerationOptions requested) {
        var capabilities = model.capabilities();
        boolean preserve = request.isPreserveLayout();
        boolean automaticView = RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView());
        boolean captured = request.getSceneReference() != null;
        if (preserve && (!capabilities.preserveLayout() || !automaticView || !captured
            || request.getDecoration() != null || !requested.includePlan())) {
            throw new BusinessException("保留排版需要支持此方式的模型、固定机位白模和实例平面图");
        }
        if (request.getDecoration() != null) validateDecoration(request, capabilities);
        if (captured && !preserve && (!capabilities.fixedScene() || !automaticView
            || request.getPromptMode() != null && !requested.concise())) {
            throw new BusinessException("当前生成方式不支持固定机位白模参考");
        }
        model.requireConfigured();
        var mode = preserve || capabilities.fixedScene() && request.getPromptMode() == null
            ? RenderGenerationOptions.PromptMode.CONCISE_V11 : requested.promptMode();
        var references = preserve ? RenderGenerationOptions.ReferenceMode.GUIDE_PLAN_PRODUCT : requested.referenceMode();
        boolean extend = preserve || capabilities.promptExtend() == Extension.NONE
            ? Boolean.TRUE.equals(request.getPromptExtend()) : requested.promptExtend();
        var effective = new RenderGenerationOptions(mode, references, extend, requested.seed(), requested.sampleIndex());
        var promptMode = promptMode(request, capabilities, effective);
        boolean orientation = promptMode == RenderPromptMode.DECOR_PRODUCTS && model.settings().option().decorOrientationPlan();
        if (orientation && capabilities.maxReferences() < 4) {
            throw new BusinessException("装修底图＋已选商品需要至少 4 张参考图，请提高模型参考图上限或更换模型");
        }
        var policy = RenderPromptPolicy.resolve(promptMode, request.getView(), captured, effective.includePlan(), request.getDecoration(), orientation);
        var plan = new Plan(effective, promptMode, policy);
        capabilities.validate(plan.parameters());
        return plan;
    }

    private static RenderPromptMode promptMode(RenderPreviewRequest request, Capabilities capabilities, RenderGenerationOptions effective) {
        if (request.isPreserveLayout()) return RenderPromptMode.PRESERVE_LAYOUT;
        if (request.getDecoration() != null) {
            return request.getReferenceMode() == null ? RenderPromptMode.DECOR_SINGLE : RenderPromptMode.DECOR_PRODUCTS;
        }
        if (!effective.concise()) return RenderPromptMode.TECHNICAL;
        return capabilities.fixedScene() ? RenderPromptMode.FIXED_SCENE : RenderPromptMode.CONCISE;
    }

    private static void validateDecoration(RenderPreviewRequest request, Capabilities capabilities) {
        boolean singleImage = request.getPromptMode() == null && request.getReferenceMode() == null;
        boolean withProducts = "CONCISE_V11".equals(request.getPromptMode()) && "GUIDE_PRODUCT".equals(request.getReferenceMode());
        if (!capabilities.decoration() || !RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView())
            || !(singleImage || withProducts && capabilities.decorProducts())
            || request.getPromptExtend() != null || request.getSeed() != null || request.getSampleIndex() != null) {
            throw new BusinessException("请使用支持对应软装预览方式的模型和常规生成参数");
        }
        if (request.getSceneReference() == null) throw new BusinessException("单图软装预览需要固定机位的装修底图");
    }
}
