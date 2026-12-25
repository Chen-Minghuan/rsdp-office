package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Provider;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient.Factory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Component
public final class RenderImageModelRegistry implements DisposableBean {
    private final Map<String, RenderImageClient> connections = new HashMap<>();
    private final Map<String, Binding> models = new LinkedHashMap<>();

    public record Option(String id, String label, String format, String alternateFormat, Capabilities capabilities) {}
    public record Binding(Option option, RenderImageClient client, String baseUrl,
                          boolean enabled, String sampleGroup) {}

    public RenderImageModelRegistry(RenderProperties properties, List<Factory> factories) {
        Map<String, Factory> factoriesByFormat = new HashMap<>();
        for (Factory factory : factories) {
            for (String key : factory.formats()) {
                String format = canonicalFormat(key);
                if (format.isEmpty() || factoriesByFormat.putIfAbsent(format, factory) != null) {
                    throw new IllegalStateException("生图格式无效或重复注册：" + key);
                }
            }
        }
        try {
            properties.getProviders().forEach((key, definition) -> {
                String format = canonicalFormat(key);
                Factory factory = factoriesByFormat.get(format);
                if (factory == null) throw new IllegalArgumentException("生图格式未绑定有效 Client：" + key);
                if (connections.containsKey(format)) throw new IllegalArgumentException("生图格式重复配置：" + key);
                register(format, definition, factory);
            });
        } catch (RuntimeException failure) {
            destroy();
            throw failure;
        }
    }

    private void register(String format, Provider definition, Factory factory) {
        var connection = definition.connection();
        var client = factory.create(connection);
        connections.put(format, client);
        var capabilities = restrict(definition, client.capabilities());
        String alternate = definition.getAlternateFormat();
        if (alternate != null) alternate = canonicalFormat(alternate);
        for (String id : definition.getModels()) {
            if (id == null || !id.matches("[A-Za-z0-9_.:/-]{1,64}") || models.containsKey(id)) {
                throw new IllegalArgumentException("生图模型 ID 无效或重复：" + id);
            }
            var option = new Option(id, id, format, alternate, capabilities);
            models.put(id, new Binding(option, client, connection.baseUrl(), definition.isEnabled(), definition.getSampleGroup()));
        }
    }

    static String canonicalFormat(String value) {
        String format = value == null ? "" : value.strip().toLowerCase(java.util.Locale.ROOT);
        return "openai".equals(format) ? "openAI" : format;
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
            if (!model.enabled() || !model.client().available()) continue;
            choices.put(model.option().id(), model.option());
        }
        return List.copyOf(choices.values());
    }

    @Override public void destroy() { connections.values().forEach(RenderImageClient::close); }
}
