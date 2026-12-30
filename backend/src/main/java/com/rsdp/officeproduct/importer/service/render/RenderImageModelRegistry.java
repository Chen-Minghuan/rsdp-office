package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Factory;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Option;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Settings;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Locale;
import java.util.stream.Collectors;

@Component
public final class RenderImageModelRegistry implements DisposableBean {
    private final Map<String, RenderImageModel> models = new LinkedHashMap<>();

    public RenderImageModelRegistry(RenderProperties properties, List<Factory> factories) {
        Map<String, Factory> factoriesByFormat = new HashMap<>();
        for (Factory factory : factories) {
            String format = canonicalFormat(factory.format());
            if (format.isEmpty() || factoriesByFormat.putIfAbsent(format, factory) != null) {
                throw new IllegalStateException("生图格式无效或重复注册：" + format);
            }
        }
        var legacy = properties.getGemini();
        if (!legacy.isEmpty() && !properties.getTtapi().isEmpty()) {
            throw new IllegalArgumentException("旧 gemini 与 ttapi 生图列表不能同时配置，请合并到 ttapi");
        }
        try {
            register("dashscope", properties.getDashscope(), factoriesByFormat);
            register("minimax", properties.getMinimax(), factoriesByFormat);
            register("ttapi", legacy.isEmpty() ? properties.getTtapi() : legacy, factoriesByFormat);
            register("openAI", properties.getOpenAi(), factoriesByFormat);
        } catch (RuntimeException failure) {
            destroy();
            throw failure;
        }
    }

    private void register(String format, List<ModelConfig> definitions, Map<String, Factory> factories) {
        if (definitions.isEmpty()) return;
        Factory factory = factories.get(format);
        if (factory == null) throw new IllegalArgumentException("生图格式未绑定模型工厂：" + format);
        for (var definition : definitions) {
            var settings = settings(factory, definition);
            String id = settings.option().id();
            if (models.containsKey(id)) throw new IllegalArgumentException("生图模型 ID 重复：" + id);
            models.put(id, factory.create(settings));
        }
    }

    static String modelId(ModelConfig definition) {
        String id = Objects.requireNonNullElse(definition.getModelId(), definition.getModelName()).strip();
        if (!id.matches("[A-Za-z0-9_.:/-]{1,64}")) throw new IllegalArgumentException("生图模型 ID 无效：" + id);
        return id;
    }

    public static Settings settings(Factory factory, ModelConfig definition) {
        String name = Objects.toString(definition.getModelName(), "").strip();
        if (name.isBlank()) throw new IllegalArgumentException("生图模型必须配置 model-name");
        String id = modelId(definition);
        String label = Objects.requireNonNullElse(definition.getModelLabel(), name).strip();
        String alternate = definition.getAlternateFormat();
        if (alternate != null) alternate = migratedFormat(alternate);
        var capabilities = restrict(definition, factory.supported(), id, name);
        var option = new Option(id, label.isEmpty() ? name : label, canonicalFormat(factory.format()), alternate,
            capabilities, Objects.requireNonNull(factory.executionMode()), factory.supportsDeferredDownload(),
            capabilities.decorProducts() && "gemini-nano-banana-3".equals(name));
        var hosts = definition.getAllowedImageHosts().stream().map(RenderImageModelRegistry::exactHost)
            .collect(Collectors.toUnmodifiableSet());
        return new Settings(option, name, definition.connection(), definition.isEnabled(), definition.getSampleGroup(), hosts,
            Objects.requireNonNull(factory.promptProtocol()));
    }

    private static String exactHost(String value) {
        String host = value.strip().toLowerCase(Locale.ROOT);
        if (host.isEmpty() || !host.equals(java.net.URI.create("https://" + host).getHost())) {
            throw new IllegalArgumentException("allowed-image-hosts 必须为精确域名");
        }
        return host;
    }

    static String migratedFormat(String value) {
        String format = canonicalFormat(value);
        return "gemini".equals(format) ? "ttapi" : format;
    }

    static String canonicalFormat(String value) {
        String format = value == null ? "" : value.strip().toLowerCase(Locale.ROOT);
        return "openai".equals(format) ? "openAI" : format;
    }

    private static Capabilities restrict(ModelConfig model, Capabilities supported, String id, String name) {
        int max = Objects.requireNonNullElse(model.getMaxReferences(), supported.maxReferences());
        boolean decoration = Objects.requireNonNullElse(model.getDecoration(), supported.decoration());
        boolean products = Objects.requireNonNullElse(model.getDecorProducts(), decoration && max >= 3 && supported.decorProducts());
        boolean preserve = Objects.requireNonNullElse(model.getPreserveLayout(), supported.preserveLayout());
        boolean instanceAudit = Objects.requireNonNullElse(model.getInstanceAudit(), supported.instanceAudit());
        boolean seed = Objects.requireNonNullElse(model.getSeed(), supported.seed());
        if (preserve && !instanceAudit) {
            throw new IllegalArgumentException("生图模型 [" + id + "] 能力配置冲突：preserve-layout=true 要求 instance-audit=true");
        }
        if (products && "gemini-nano-banana-3".equals(name) && max < 4) {
            throw new IllegalArgumentException("生图模型 [" + id + "] 能力配置冲突：decor-products=true 要求 max-references 至少为 4");
        }
        if (max < 2 || max > supported.maxReferences() || decoration && !supported.decoration()
            || products && (!supported.decorProducts() || !decoration || max < 3)
            || preserve && !supported.preserveLayout() || seed && !supported.seed()) {
            throw new IllegalArgumentException("生图模型能力与协议冲突");
        }
        if (instanceAudit && !supported.instanceAudit()) throw new IllegalArgumentException("生图协议不支持逐件审核");
        return new Capabilities(supported.fixedScene(), decoration, products, preserve, instanceAudit,
            supported.promptExtend(), seed, max);
    }

    public RenderImageModel find(String id) { return models.get(id); }

    public RenderImageModel require(String id) {
        var binding = find(id);
        if (binding == null) throw new BusinessException("不支持所选效果图模型，请刷新后重新选择");
        return binding;
    }

    public List<Option> available() {
        return models.values().stream().filter(model -> model.settings().enabled() && model.available())
            .map(RenderImageModel::option).toList();
    }

    @Override public void destroy() { models.values().forEach(RenderImageModel::close); }
}
