package com.rsdp.officeproduct.importer.service.vision;

import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import org.springframework.stereotype.Component;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@Component
public final class VisionModelRegistry {
    private final Map<String, VisionModel.Factory> factories = new HashMap<>();
    private final Map<String, VisionModel> models = new LinkedHashMap<>();
    private final Set<String> layoutReferenceIds = new HashSet<>();

    public VisionModelRegistry(VisionProperties properties, OpenAiGatewayProperties gateway, List<VisionModel.Factory> adapters) {
        for (var adapter : adapters) {
            String protocol = canonical(adapter.protocol());
            if (protocol.isEmpty() || factories.putIfAbsent(protocol, adapter) != null)
                throw new IllegalStateException("识图协议无效或重复注册：" + protocol);
        }
        properties.getModels().forEach((protocol, definitions) -> {
            var factory = factory(protocol);
            for (var definition : definitions) {
                var connection = new Connection(definition.getBaseUrl(), definition.getApiKey());
                if (definition.isUseSharedOpenAiGateway()) connection = gateway.resolve(connection);
                var settings = new VisionModel.Settings(definition.getModelId(), definition.getModelName(), definition.getModelLabel(),
                    factory.protocol(), connection.baseUrl(), connection.apiKey(), definition.isEnabled());
                if (models.containsKey(settings.id())) throw new IllegalArgumentException("识图模型 ID 重复：" + settings.id());
                models.put(settings.id(), factory.create(settings));
                if (definition.isLayoutReference()) layoutReferenceIds.add(settings.id());
            }
        });
    }

    private static String canonical(String protocol) {
        return protocol.strip().replace("-", "").toLowerCase(Locale.ROOT);
    }

    VisionModel.Factory factory(String protocol) {
        var adapter = factories.get(canonical(protocol));
        if (adapter == null) throw new IllegalArgumentException("识图协议未绑定模型工厂：" + protocol);
        return adapter;
    }

    VisionModel find(String id) { return models.get(id); }

    List<VisionModel> layoutReferenceModels() {
        return models.values().stream().filter(model -> layoutReferenceIds.contains(model.id()) && model.settings().available()).toList();
    }
}
