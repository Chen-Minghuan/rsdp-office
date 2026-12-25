package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Provider;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelAdapter.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelAdapter.Factory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.net.URI;
import java.util.Set;

@Component
public final class RenderImageModelRegistry implements DisposableBean {
    private final Map<String, RenderImageModelAdapter> connections = new HashMap<>();
    private final Map<String, Binding> models = new LinkedHashMap<>();

    public record Option(String id, String label, String format, String alternateFormat, Capabilities capabilities) {}
    public record Binding(Option option, RenderImageModelAdapter adapter, String baseUrl,
                          boolean enabled, String sampleGroup) {}

    public RenderImageModelRegistry(RenderProperties properties, List<Factory> factories) {
        Map<String, Factory> protocols = new HashMap<>();
        for (Factory factory : factories) {
            for (String protocol : factory.protocols()) {
                if (protocols.putIfAbsent(protocol, factory) != null) throw new IllegalStateException("生图协议重复注册：" + protocol);
            }
        }
        properties.getProviders().forEach((formatKey, definition) -> {
            String format = canonicalFormat(formatKey);
            var connection = definition.connection(format);
            if (connection == null || !protocols.containsKey(connection.protocol())) {
                throw new IllegalArgumentException("生图格式未绑定有效 Client：" + formatKey);
            }
            var adapter = connections.computeIfAbsent(format, ignored -> protocols.get(connection.protocol()).connect(connection));
            for (String id : definition.getModels()) {
                if (id == null || !id.matches("[A-Za-z0-9_.:/-]{1,64}") || models.containsKey(id)) {
                    throw new IllegalArgumentException("生图模型 ID 无效或重复：" + id);
                }
                var option = new Option(id, id, format, definition.getAlternateFormat(),
                    restrict(definition, adapter.capabilities()));
                models.put(id, new Binding(option, adapter, connection.baseUrl(), definition.isEnabled(),
                    definition.getSampleGroup()));
            }
        });
    }

    private static String canonicalFormat(String value) {
        if (value == null) return "";
        return "openai".equalsIgnoreCase(value) ? "openAI" : value.strip().toLowerCase(java.util.Locale.ROOT);
    }

    private static RenderProperties.Connection effectiveConnection(RenderProperties.Connection connection) {
        if (connection == null || !"auto".equals(connection.protocol())) return connection;
        try {
            String host = URI.create(connection.baseUrl()).getHost();
            boolean official = host != null && Set.of("api.ttapi.org", "api.ttapi.io").contains(host.toLowerCase(java.util.Locale.ROOT));
            return new RenderProperties.Connection(official ? "gemini" : "openAI", connection.baseUrl(), connection.apiKey());
        } catch (IllegalArgumentException invalid) {
            return new RenderProperties.Connection("openAI", connection.baseUrl(), connection.apiKey());
        }
    }

    private static Capabilities restrict(Provider model, Capabilities supported) {
        int max = Objects.requireNonNullElse(model.getMaxReferences(), supported.maxReferences());
        boolean decoration = Objects.requireNonNullElse(model.getDecoration(), supported.decoration());
        boolean products = Objects.requireNonNullElse(model.getDecorProducts(), decoration && max >= 3 && supported.decorProducts());
        boolean preserve = Objects.requireNonNullElse(model.getPreserveLayout(), supported.preserveLayout());
        boolean instanceAudit = Objects.requireNonNullElse(model.getInstanceAudit(), supported.instanceAudit());
        boolean seed = Objects.requireNonNullElse(model.getSeed(), supported.seed());
        if (max < 2 || max > supported.maxReferences() || decoration && !supported.decoration()
            || products && (!supported.decorProducts() || !decoration || max < 3)
            || preserve && !supported.preserveLayout() || seed && !supported.seed()) {
            throw new IllegalArgumentException("生图供应商能力与协议冲突");
        }
        if (instanceAudit && !supported.instanceAudit()) throw new IllegalArgumentException("生图供应商协议不支持逐件审核");
        return new Capabilities(supported.fixedScene(), decoration, products, preserve, instanceAudit,
            supported.promptExtend(), seed, supported.background(), max);
    }

    public Binding find(String id) { return models.get(id); }

    public Binding require(String id) {
        var binding = find(id);
        if (binding == null) throw new BusinessException("不支持所选效果图模型，请刷新后重新选择");
        return binding;
    }

    public List<Option> available() {
        Map<String, Option> choices = new LinkedHashMap<>();
        for (var model : models.values()) {
            if (!model.enabled() || !model.adapter().available()) continue;
            choices.put(model.option().id(), model.option());
        }
        return List.copyOf(choices.values());
    }

    @Override public void destroy() { connections.values().forEach(RenderImageModelAdapter::close); }
}
