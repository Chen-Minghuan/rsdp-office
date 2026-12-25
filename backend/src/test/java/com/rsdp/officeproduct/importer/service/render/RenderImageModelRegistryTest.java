package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Provider;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelAdapter.Capabilities;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelAdapter.Extension;
import org.junit.jupiter.api.Test;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

class RenderImageModelRegistryTest {
    @Test void modelsShareProviderAdapterAndEveryEnabledModelIsListed() {
        var connections = new AtomicInteger();
        var adapter = new StubAdapter();
        var factory = new RenderImageModelAdapter.Factory() {
            public Set<String> protocols() { return Set.of("test-protocol"); }
            public RenderImageModelAdapter connect(Connection connection) {
                connections.incrementAndGet();
                assertEquals("https://render.example.test/v1", connection.baseUrl());
                assertEquals("test-secret", connection.apiKey());
                return adapter;
            }
        };
        var properties = new RenderProperties();
        properties.getProviders().put("shared", provider(List.of("image-a", "image-b")));
        var registry = new RenderImageModelRegistry(properties, List.of(factory));

        assertEquals(1, connections.get());
        assertSame(adapter, registry.require("image-a").adapter());
        assertSame(adapter, registry.require("image-b").adapter());
        assertEquals(List.of("image-a", "image-b"), registry.available().stream().map(RenderImageModelRegistry.Option::id).toList());
        assertEquals("image-b", registry.require("image-b").option().label());
        assertEquals("test-protocol", registry.require("image-b").adapter().protocol());
    }

    @Test void disabledModelsAreNotListedAndUnknownModelCannotResolve() {
        var properties = new RenderProperties();
        var disabled = provider(List.of("hidden"));
        disabled.setEnabled(false);
        properties.getProviders().put("shared", disabled);
        var registry = new RenderImageModelRegistry(properties, List.of(new StubFactory()));

        assertTrue(registry.available().isEmpty());
        assertNull(registry.find("missing"));
        assertThrows(com.rsdp.officeproduct.importer.common.BusinessException.class, () -> registry.require("missing"));
    }

    @Test void oldProviderSettingsRemainAvailableAsConnectionFallback() {
        var properties = new RenderProperties();
        properties.setApiKey("legacy-key");
        properties.setBaseUrl("https://legacy.example.test/api/v1");
        var connection = properties.connection("qwen");

        assertEquals("dashscope", connection.protocol());
        assertEquals("legacy-key", connection.apiKey());
        assertEquals("https://legacy.example.test/api/v1", connection.baseUrl());
    }

    private static Provider provider(List<String> modelIds) {
        var provider = new Provider();
        provider.setProtocol("test-protocol");
        provider.setBaseUrl("https://render.example.test/v1/");
        provider.setApiKey(" test-secret ");
        provider.setModels(modelIds);
        return provider;
    }

    private static final class StubFactory implements RenderImageModelAdapter.Factory {
        public Set<String> protocols() { return Set.of("test-protocol"); }
        public RenderImageModelAdapter connect(Connection connection) { return new StubAdapter(); }
    }

    private static final class StubAdapter implements RenderImageModelAdapter {
        private final Capabilities capabilities = new Capabilities(false, false, false, false, false,
            Extension.DIRECT, true, false, 3);
        public String protocol() { return "test-protocol"; }
        public String platform() { return "test"; }
        public Capabilities capabilities() { return capabilities; }
        public boolean available() { return true; }
        public void requireConfigured(String model) { }
        public Result submit(Request request) { return Result.accepted("task-1", "request-1"); }
    }
}
