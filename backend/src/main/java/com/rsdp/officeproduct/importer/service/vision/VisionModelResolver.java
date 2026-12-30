package com.rsdp.officeproduct.importer.service.vision;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
@RequiredArgsConstructor
public final class VisionModelResolver {
    private final VisionModelRegistry registry;

    public VisionModel resolve(String id) {
        var model = id == null ? null : registry.find(id);
        if (model == null) throw new VisionFailure("UNAVAILABLE", JsonNodeFactory.instance.objectNode()
            .put("modelId", id == null ? "" : id));
        requireAvailable(model.settings());
        return model;
    }

    public VisionModel resolve(VisionModel.Settings settings) {
        requireAvailable(settings);
        return registry.factory(settings.protocol()).create(settings);
    }

    public List<VisionModel> layoutReferenceModels() {
        return registry.layoutReferenceModels();
    }

    private static void requireAvailable(VisionModel.Settings settings) {
        if (!settings.available()) throw new VisionFailure("UNAVAILABLE", JsonNodeFactory.instance.objectNode()
            .put("modelId", settings.id()).put("protocol", settings.protocol()).put("requestedModel", settings.modelName()));
    }
}
