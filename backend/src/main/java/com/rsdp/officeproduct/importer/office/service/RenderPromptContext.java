package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageReference;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.PromptProtocol;
import java.util.List;

record RenderPromptContext(RenderPromptMode mode, String view, String style, String instructions, JsonNode scene,
                           RenderFurnitureBindings.Prepared bindings, RenderLayoutContext.Prepared physical,
                           RenderProductReferences.Prepared products, RenderSpatialControl.Prepared spatial,
                           List<ImageReference> generationImages, PromptProtocol protocol, RenderPromptPolicy policy) {
    RenderPromptContext {
        if (mode == null || protocol == null || policy == null || scene == null || !scene.path("furniture").isArray()
            || mode != RenderPromptMode.DECOR_SINGLE && (bindings == null || physical == null || products == null || spatial == null)) {
            throw new BusinessException("生图提示词缺少场景数据");
        }
        generationImages = List.copyOf(generationImages);
        instructions = instructions == null ? "" : instructions;
    }

    static RenderPromptContext decoration(JsonNode scene, String instructions, List<ImageReference> images, PromptProtocol protocol, RenderPromptPolicy policy) {
        return new RenderPromptContext(RenderPromptMode.DECOR_SINGLE, RenderPreviewScene.AUTOMATIC_VIEW, "", instructions,
            scene, null, null, RenderProductReferences.Prepared.empty(), null, images, protocol, policy);
    }

    boolean decorOrientationPlan() { return policy.decorOrientationPlan(); }
    boolean automatic() { return RenderPreviewScene.AUTOMATIC_VIEW.equals(view); }
    boolean lockCamera() { return policy.camera() == RenderPromptPolicy.CameraPolicy.LOCK_REFERENCE_CAMERA; }
}
