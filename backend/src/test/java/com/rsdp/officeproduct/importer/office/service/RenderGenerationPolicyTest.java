package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.service.DashScopeImageModel;
import com.rsdp.officeproduct.importer.service.MiniMaxImageModel;
import com.rsdp.officeproduct.importer.service.render.OpenAiImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry;
import com.rsdp.officeproduct.importer.service.render.TtapiImageModel;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RenderGenerationPolicyTest {
    private final RenderPreviewRequest request = new RenderPreviewRequest();

    private RenderImageModel model(RenderImageModel.Factory factory, String sampleGroup) {
        var config = new RenderProperties.ModelConfig();
        config.setModelName("test-model");
        config.setSampleGroup(sampleGroup);
        var settings = RenderImageModelRegistry.settings(factory, config);
        var model = mock(RenderImageModel.class);
        when(model.settings()).thenReturn(settings);
        when(model.capabilities()).thenReturn(settings.option().capabilities());
        return model;
    }

    private RenderGenerationPolicy.Plan resolve(RenderImageModel model) {
        if (request.getView() == null) request.setView("AUTO");
        return RenderGenerationPolicy.resolve(model, request, RenderGenerationPolicy.requested(request));
    }

    @ParameterizedTest
    @CsvSource({"A,TECHNICAL_V10,GUIDE_PLAN_PRODUCT,false", "B,CONCISE_V11,GUIDE_PLAN_PRODUCT,false",
        "C,CONCISE_V11,GUIDE_PRODUCT,false", "D,CONCISE_V11,GUIDE_PLAN_PRODUCT,true", "E,,,"})
    void keepsExperimentGroupsAndOnlyForwardsProtocolParameters(String group, String prompt, String references, Boolean extend) {
        var direct = model(new DashScopeImageModel.Factory(null), null);
        request.setPromptMode(prompt);
        request.setReferenceMode(references);
        request.setPromptExtend(extend);
        request.setSeed(42L);
        request.setSampleIndex(7);
        var plan = resolve(direct);
        var manifest = plan.manifest(direct.settings());
        assertEquals(group, manifest.path("sampleGroup").asText());
        assertEquals("AE".contains(group) ? "technical-v11-structured" : "visual-task-v3-structured", manifest.path("promptVersion").asText());
        assertEquals("AE".contains(group) ? "technical-v10" : "visual-task-v1", plan.options().manifest().path("promptVersion").asText());
        assertEquals("AE".contains(group) ? RenderPromptMode.TECHNICAL : RenderPromptMode.CONCISE, plan.mode());
        assertEquals(7, manifest.path("sampleIndex").asInt());
        assertEquals(new RenderImageModel.GenerationParameters(extend == null || extend, 42L), plan.parameters());
        assertFalse(plan.sceneReference());
    }

    @Test void preservingLayoutUsesConcisePlanAndOnlyExplicitDirectWithoutChangingRequestedOptions() {
        var direct = model(new DashScopeImageModel.Factory(null), null);
        request.setView("AUTO");
        request.setPreserveLayout(true);
        assertThrows(BusinessException.class, () -> resolve(direct));
        request.setSceneReference(new RenderPreviewRequest.SceneReference("capture", null));
        var original = RenderGenerationPolicy.requested(request);
        var plan = RenderGenerationPolicy.resolve(direct, request, original);
        assertEquals(RenderGenerationOptions.baseline(), original);
        assertEquals(RenderPromptMode.PRESERVE_LAYOUT, plan.mode());
        assertTrue(plan.sceneReference());
        assertTrue(plan.options().concise());
        assertTrue(plan.options().includePlan());
        assertFalse(plan.parameters().promptExtend());
        request.setPromptExtend(true);
        assertTrue(resolve(direct).parameters().promptExtend());
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        assertThrows(BusinessException.class, () -> resolve(direct));
    }

    @Test void fixedSceneDefaultsAndOverridesRespectExtensionAndSeedRestrictions() {
        var automatic = model(new MiniMaxImageModel.Factory(null), "custom");
        var none = model(new OpenAiImageModel.Factory(null), null);
        var plan = resolve(automatic);
        assertEquals(RenderPromptMode.FIXED_SCENE, plan.mode());
        assertTrue(plan.options().concise());
        assertTrue(plan.parameters().promptExtend());
        var manifest = plan.manifest(automatic.settings());
        assertEquals("custom", manifest.path("sampleGroup").asText());
        assertEquals("automatic", manifest.path("promptExtendMode").asText());
        assertEquals("fixed-scene-v3-structured", manifest.path("promptVersion").asText());
        assertFalse(resolve(none).parameters().promptExtend());
        request.setPromptExtend(false);
        assertThrows(BusinessException.class, () -> resolve(automatic));
        request.setPromptExtend(true);
        assertThrows(BusinessException.class, () -> resolve(none));
        request.setPromptExtend(null);
        request.setSeed(42L);
        assertThrows(BusinessException.class, () -> resolve(none));
    }

    @Test void ttapiGeminiNeedsFourSlotsOnlyForDecorProducts() {
        var config = new RenderProperties.ModelConfig();
        config.setModelName("gemini-nano-banana-3");
        config.setModelId("custom-instance");
        var factory = new TtapiImageModel.Factory(null);
        var model = mock(RenderImageModel.class);
        when(model.settings()).thenAnswer(call -> RenderImageModelRegistry.settings(factory, config));
        when(model.capabilities()).thenAnswer(call -> model.settings().option().capabilities());
        request.setView("AUTO");
        request.setSceneReference(new RenderPreviewRequest.SceneReference("capture", null));
        assertFalse(resolve(model).decorOrientationPlan());
        request.setDecoration(new RenderPreviewRequest.Decoration("oak",true,false,false));
        assertFalse(resolve(model).decorOrientationPlan());
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        assertTrue(resolve(model).decorOrientationPlan());
        config.setMaxReferences(3);
        assertTrue(assertThrows(IllegalArgumentException.class, () -> resolve(model)).getMessage().contains("max-references"));
    }

    @Test void decorationRequiresFixedCaptureAndAcceptsSingleOrProductModesOnly() {
        var fixed = model(new OpenAiImageModel.Factory(null), null);
        request.setView("AUTO");
        request.setDecoration(new RenderPreviewRequest.Decoration("oak", true, false, false));
        assertThrows(BusinessException.class, () -> resolve(fixed));
        request.setSceneReference(new RenderPreviewRequest.SceneReference("capture", null));
        assertTrue(resolve(fixed).sceneReference());
        assertEquals(RenderPromptMode.DECOR_SINGLE, resolve(fixed).mode());
        request.setPromptMode("CONCISE_V11");
        assertThrows(BusinessException.class, () -> resolve(fixed));
        request.setReferenceMode("GUIDE_PRODUCT");
        assertFalse(resolve(fixed).options().includePlan());
        assertEquals(RenderPromptMode.DECOR_PRODUCTS, resolve(fixed).mode());
        request.setSampleIndex(1);
        assertThrows(BusinessException.class, () -> resolve(fixed));
    }
}
