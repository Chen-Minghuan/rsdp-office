package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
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
    private static final String LEGACY_GATEWAY = "gemini-nano-banana-3";
    private static final String LEGACY_MODEL = "gemini-4-hydrogen";
    private final RenderProperties properties;
    private final VisionModelResolver models;

    VisionModel resolve(String renderId, JsonNode route) {
        String id = properties.getProductHotspots().getModelId();
        if (id != null && !id.isBlank()) return models.resolve(id.strip());

        String format = route.path("format").asText(route.path("protocol").asText());
        String gatewayId = "ttapi".equalsIgnoreCase(format) || "gemini".equalsIgnoreCase(format)
            ? route.path("modelName").asText(renderId) : renderId;
        var gateway = properties.getOpenAi().stream()
            .filter(config -> config.getModelName() != null && LEGACY_GATEWAY.equals(config.getModelName().strip()))
            .filter(config -> Objects.requireNonNullElse(config.getModelId(), LEGACY_GATEWAY).strip().equals(gatewayId))
            .findFirst().orElseThrow(() -> new VisionFailure("UNAVAILABLE", JsonNodeFactory.instance.objectNode()
                .put("modelId", gatewayId).put("requestedModel", LEGACY_MODEL).put("protocol", "openAI")));
        var connection = gateway.connection();
        return models.resolve(new VisionModel.Settings(gatewayId, LEGACY_MODEL, null, "openAI",
            connection.baseUrl(), connection.apiKey(), gateway.isEnabled()));
    }
}
