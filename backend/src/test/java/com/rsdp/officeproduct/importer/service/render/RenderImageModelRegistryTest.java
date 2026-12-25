package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.service.MiniMaxImageClient;
import com.rsdp.officeproduct.importer.service.QwenImageClient;
import com.rsdp.officeproduct.importer.config.RenderProperties.Provider;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageClient.Extension;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.client.RestTemplate;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

class RenderImageModelRegistryTest {
    @Test void modelsShareClientAndEveryEnabledModelIsListed() {
        var connections = new AtomicInteger();
        var client = new StubClient();
        var factory = new RenderImageClient.Factory() {
            public Set<String> formats() { return Set.of("Test-Format"); }
            public RenderImageClient create(Connection connection) {
                connections.incrementAndGet();
                assertEquals("https://render.example.test/v1", connection.baseUrl());
                assertEquals("test-secret", connection.apiKey());
                return client;
            }
        };
        var properties = new RenderProperties();
        properties.getProviders().put("test-format", provider(List.of("image-a", "image-b")));
        assertFalse(properties.toString().contains("test-secret"));
        var registry = new RenderImageModelRegistry(properties, List.of(factory));

        assertEquals(1, connections.get());
        assertSame(client, registry.require("image-a").client());
        assertSame(client, registry.require("image-b").client());
        assertEquals(List.of("image-a", "image-b"), registry.available().stream().map(RenderImageModelRegistry.Option::id).toList());
        assertEquals("image-b", registry.require("image-b").option().label());
        assertEquals("test-format", registry.require("image-b").client().format());
        registry.destroy();
        assertEquals(1, client.closed);
    }

    @Test void disabledModelsAreNotListedAndUnknownModelCannotResolve() {
        var properties = new RenderProperties();
        var disabled = provider(List.of("hidden"));
        disabled.setEnabled(false);
        properties.getProviders().put("test-format", disabled);
        var registry = new RenderImageModelRegistry(properties, List.of(new StubFactory()));

        assertTrue(registry.available().isEmpty());
        assertNull(registry.find("missing"));
        assertThrows(BusinessException.class, () -> registry.require("missing"));
        assertThrows(BusinessException.class, () -> new RenderImageModelResolver(registry).resolve("hidden"));
    }

    @Test void rejectsUnknownAndLegacyFormatsEvenWithRealGatewayFactories() {
        var json = new ObjectMapper();
        for (String key : List.of("auto", "ttapi", "shared")) {
            var properties = new RenderProperties();
            properties.getProviders().put(key, provider(List.of("model")));
            assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties,
                List.of(new GeminiImageClient.Factory(json), new OpenAiImageClient.Factory(json))));
        }
    }

    @Test void rejectsDuplicateFactoriesFormatsModelsAndCapabilityConflicts() {
        var properties = new RenderProperties();
        var factory = new StubFactory();
        assertThrows(IllegalStateException.class, () -> new RenderImageModelRegistry(properties, List.of(factory, factory)));
        var first = provider(List.of("image-a"));
        properties.getProviders().put("test-format", first);
        properties.getProviders().put("TEST-FORMAT", provider(List.of("image-b")));
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, List.of(factory)));
        properties.getProviders().remove("TEST-FORMAT");
        properties.getProviders().put("gemini", provider(List.of("image-a")));
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties,
            List.of(factory, new GeminiImageClient.Factory(new ObjectMapper()))));
        properties.getProviders().remove("gemini");
        first.setMaxReferences(4);
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, List.of(factory)));
    }

    @Test void bindsApplicationYamlWithOnlyTestCredentials() throws Exception {
        var environment = new MockEnvironment().withProperty("RSDP_RENDER_API_KEY", "test-qwen")
            .withProperty("RSDP_RENDER_MINIMAX_API_KEY", "test-mini").withProperty("RSDP_RENDER_TTAPI_API_KEY", "test-relay");
        new YamlPropertySourceLoader().load("config", new ClassPathResource("application.yml"))
            .forEach(environment.getPropertySources()::addLast);
        var properties = Binder.get(environment).bind("rsdp.render", RenderProperties.class).get();
        assertEquals(Set.of("dashscope", "minimax", "gemini", "openAI"), properties.getProviders().keySet());
        var json = new ObjectMapper();
        var registry = new RenderImageModelRegistry(properties, List.of(new QwenImageClient.Factory(new RestTemplate()),
            new MiniMaxImageClient.Factory(json), new GeminiImageClient.Factory(json), new OpenAiImageClient.Factory(json)));
        try {
            assertEquals(List.of("qwen-image-3.0", "qwen-image-3.0-pro", "MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed",
                "gemini-nano-banana-3"), new RenderImageModelResolver(registry).options().models());
            assertInstanceOf(QwenImageClient.class, registry.require("qwen-image-3.0").client());
            assertInstanceOf(MiniMaxImageClient.class, registry.require("MiniMax-H3-Image").client());
            assertInstanceOf(OpenAiImageClient.class, registry.require("gemini-nano-banana-3").client());
            assertEquals("openAI", registry.require("gemini-nano-banana-3").option().format());
        } finally { registry.destroy(); }
    }

    @Test void formatNotHostSelectsClientAndInvalidConnectionsAreFiltered() {
        var properties = new RenderProperties();
        var open = provider(List.of("chat"));
        open.setBaseUrl("https://api.ttapi.org");
        properties.getProviders().put("openai", open);
        properties.getProviders().put("gemini", provider(List.of("native")));
        var missing = provider(List.of("no-key"));
        missing.setApiKey("");
        missing.setBaseUrl("https://dashscope.aliyuncs.com/api/v1");
        properties.getProviders().put("dashscope", missing);
        properties.getProviders().put("minimax", provider(List.of("invalid-address")));
        var json = new ObjectMapper();
        var registry = new RenderImageModelRegistry(properties, List.of(new GeminiImageClient.Factory(json),
            new OpenAiImageClient.Factory(json), new QwenImageClient.Factory(new RestTemplate()), new MiniMaxImageClient.Factory(json)));
        try {
            assertEquals(List.of("openAI", "gemini"), registry.available().stream().map(RenderImageModelRegistry.Option::format).toList());
            assertInstanceOf(OpenAiImageClient.class, registry.require("chat").client());
            assertInstanceOf(GeminiImageClient.class, registry.require("native").client());
        } finally { registry.destroy(); }
    }

    private static Provider provider(List<String> modelIds) {
        var provider = new Provider();
        provider.setBaseUrl("https://render.example.test/v1/");
        provider.setApiKey(" test-secret ");
        provider.setModels(modelIds);
        return provider;
    }

    private static final class StubFactory implements RenderImageClient.Factory {
        public Set<String> formats() { return Set.of("test-format"); }
        public RenderImageClient create(Connection connection) { return new StubClient(); }
    }

    private static final class StubClient implements RenderImageClient {
        private int closed;
        public void close() { closed++; }
        private final Capabilities capabilities = new Capabilities(false, false, false, false, false,
            Extension.DIRECT, true, false, 3);
        public String format() { return "test-format"; }
        public String platform() { return "test"; }
        public Capabilities capabilities() { return capabilities; }
        public boolean available() { return true; }
        public void requireConfigured(String model) { }
        public Result submit(Request request) { return Result.accepted("task-1", "request-1"); }
    }
}
