package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.service.vision.VisionFailure;
import com.rsdp.officeproduct.importer.service.vision.VisionModel;
import com.rsdp.officeproduct.importer.service.vision.VisionModelResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import java.util.Objects;

@Component
@RequiredArgsConstructor
final class RenderLocationModelResolver {
    private static final String NANO_BANANA_MODEL = "gemini-nano-banana-3";
    private static final String HYDROGEN_MODEL = "gemini-4-hydrogen";
    private final RenderProperties properties;
    private final VisionModelResolver models;
    private final OpenAiGatewayProperties sharedGateway;

    VisionModel resolve(String renderId) {
        String id = properties.getProductHotspots().getModelId();
        if (id != null && !id.isBlank()) return models.resolve(id.strip());

        var gateway = properties.getOpenAi().stream()
            .filter(config -> config.getModelName() != null && NANO_BANANA_MODEL.equals(config.getModelName().strip()))
            .filter(config -> Objects.requireNonNullElse(config.getModelId(), NANO_BANANA_MODEL).strip().equals(renderId))
            .findFirst().orElseThrow(() -> new VisionFailure("UNAVAILABLE", JsonNodeFactory.instance.objectNode()
                .put("modelId", renderId).put("requestedModel", HYDROGEN_MODEL).put("protocol", "openAI")));
        var connection = gateway.connection(sharedGateway);
        return models.resolve(new VisionModel.Settings(renderId, HYDROGEN_MODEL, null, "openAI",
            connection.baseUrl(), connection.apiKey(), gateway.isEnabled()));
    }
}
