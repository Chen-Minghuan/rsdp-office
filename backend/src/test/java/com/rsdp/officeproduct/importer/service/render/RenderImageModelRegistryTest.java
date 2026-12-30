package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;
import com.rsdp.officeproduct.importer.service.DashScopeImageModel;
import com.rsdp.officeproduct.importer.service.MiniMaxImageModel;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class RenderImageModelRegistryTest {
    @EnableConfigurationProperties(RenderProperties.class)
    static class Config {}

    @Test void bindsGroupedModelsAndRejectsObsoleteConfiguration() {
        var runner = new ApplicationContextRunner().withUserConfiguration(Config.class)
            .withPropertyValues("rsdp.render.open-ai[0].model-name=shared", "rsdp.render.open-ai[0].model-id=first",
                "rsdp.render.open-ai[1].model-name=shared", "rsdp.render.open-ai[1].model-label=Backup");
        runner.run(context -> {
            var models = context.getBean(RenderProperties.class).getOpenAi();
            assertEquals(2, models.size());
            assertEquals("first", models.getFirst().getModelId());
            assertEquals("Backup", models.getLast().getModelLabel());
        });
        runner.withPropertyValues("rsdp.render.providers.openAI.models[0]=old").run(context ->
            assertNotNull(context.getStartupFailure()));
    }

    @Test void closesAlreadyCreatedInstancesOnRegistrationFailure() {
        var properties = new RenderProperties();
        properties.setDashscope(List.of(model("dup", "a", "one"), model("dup", "b", "two")));
        var factory = mock(RenderImageModel.Factory.class);
        var first = mock(RenderImageModel.class);
        when(factory.format()).thenReturn("dashscope");
        when(factory.promptProtocol()).thenCallRealMethod();
        when(factory.executionMode()).thenReturn(RenderImageModel.ExecutionMode.REMOTE_ASYNC);
        when(factory.supported()).thenReturn(new DashScopeImageModel.Factory(http).supported());
        when(factory.create(any())).thenReturn(first);
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, List.of(factory), new OpenAiGatewayProperties()));
        verify(first).close();
    }
    private final RestTemplate http = new RestTemplate();
    private final ObjectMapper json = new ObjectMapper();
    private final List<RenderImageModel.Factory> factories = List.of(new DashScopeImageModel.Factory(http),
        new MiniMaxImageModel.Factory(json), new OpenAiImageModel.Factory(json));

    private ModelConfig model(String id, String name, String host) {
        var config = new ModelConfig();
        config.setModelId(id);
        config.setModelName(name);
        config.setBaseUrl("https://" + host + ".test/api/v1/");
        config.setApiKey(" test-secret-" + host + " ");
        return config;
    }

    @Test void sameProtocolIsolatesEndpointsKeysNamesAndOptions() throws Exception {
        var properties = new RenderProperties();
        var first = model("local-a", "shared", "one");
        first.setModelLabel("首选");
        first.setMaxReferences(2);
        first.setSeed(false);
        var second = model("local-b", "shared", "two");
        var third = model(null, "other", "two");
        var disabled = model("disabled", "shared", "one");
        disabled.setEnabled(false);
        properties.setDashscope(List.of(first, second, third, disabled));
        var server = MockRestServiceServer.bindTo(http).build();
        var registry = new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties());
        try {
            var resolver = new RenderImageModelResolver(registry);
            assertEquals(List.of("local-a", "local-b", "other"), resolver.options().models());
            assertEquals(List.of("首选", "shared", "other"), registry.available().stream().map(RenderImageModel.Option::label).toList());
            assertFalse(json.writeValueAsString(resolver.options()).contains("test-secret"));
            assertFalse(properties.toString().contains("test-secret"));
            assertThrows(BusinessException.class, () -> resolver.resolve("disabled"));
            assertThrows(BusinessException.class, () -> resolver.resolve("missing"));
            assertNotSame(registry.require("local-a"), registry.require("local-b"));
            var seeded = new GenerationParameters(true, 42L);
            assertThrows(BusinessException.class, () -> registry.require("local-a").submit(
                new RenderImageModel.Request(List.of(new byte[]{1}), "布局", seeded)));
            assertEquals(2, registry.require("local-a").capabilities().maxReferences());
            assertEquals(3, registry.require("local-b").capabilities().maxReferences());
            for (var config : List.of(first, second, third)) {
                server.expect(requestTo(config.connection().baseUrl() + "/services/aigc/image-generation/generation"))
                    .andExpect(header("Authorization", "Bearer " + config.connection().apiKey()))
                    .andExpect(jsonPath("$.model").value(config.getModelName()))
                    .andExpect(config == second ? jsonPath("$.parameters.seed").value(42) : jsonPath("$.parameters.seed").doesNotExist())
                    .andRespond(withSuccess("{\"output\":{\"task_id\":\"task\"}}", MediaType.APPLICATION_JSON));
            }
            for (var id : resolver.options().models()) {
                var instance = resolver.resolve(id);
                var options = id.equals("local-b") ? seeded : new GenerationParameters(true, null);
                assertEquals("task", instance.submit(new RenderImageModel.Request(List.of(new byte[]{1}), "布局", options)).taskId());
            }
            server.verify();
        } finally { registry.destroy(); }
    }

    @Test void rejectsDuplicateFactoriesMissingNamesDuplicateIdsAndInvalidCapabilities() {
        var properties = new RenderProperties();
        var factory = factories.getFirst();
        assertThrows(IllegalStateException.class, () -> new RenderImageModelRegistry(properties, List.of(factory, factory), new OpenAiGatewayProperties()));
        var first = model("id", " ", "one");
        properties.getDashscope().add(first);
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()));
        first.setModelName("shared");
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, List.of(), new OpenAiGatewayProperties()));
        first.setMaxReferences(4);
        assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()));
    }

    @Test void rejectsConflictingCapabilitiesBeforeCreatingClients() {
        var properties = new RenderProperties();
        var qwen = model("audit-id", "qwen-image-3.0", "example");
        properties.getDashscope().add(qwen);
        qwen.setInstanceAudit(false);
        var conflict = assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()));
        assertTrue(conflict.getMessage().contains("audit-id") && conflict.getMessage().contains("instance-audit"));
        assertFalse(conflict.getMessage().contains("test-secret"));
        qwen.setPreserveLayout(false);
        new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()).destroy();
        qwen.setInstanceAudit(true);
        new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()).destroy();
        var banana = model("studio", "gemini-nano-banana-3", "example");
        properties.getOpenAi().add(banana);
        banana.setMaxReferences(3);
        var capacity = assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()));
        assertTrue(capacity.getMessage().contains("studio") && capacity.getMessage().contains("max-references"));
        banana.setDecorProducts(false);
        new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()).destroy();
    }

    @Test void bindsApplicationYamlWithOnlyTestCredentials() throws Exception {
        var environment = new MockEnvironment().withProperty("RSDP_RENDER_API_KEY", "test-qwen")
            .withProperty("RSDP_RENDER_MAX_CONCURRENCY", "8").withProperty("RSDP_RENDER_MODEL_CONCURRENCY", "3")
            .withProperty("RSDP_RENDER_QUEUE_CAPACITY", "0").withProperty("RSDP_RENDER_QUEUE_TIMEOUT_SECONDS", "120")
            .withProperty("RSDP_RENDER_MINIMAX_API_KEY", "test-mini").withProperty("RSDP_RENDER_OPENAI_API_KEY", "test-relay");
        new YamlPropertySourceLoader().load("config", new ClassPathResource("application.yml"))
            .forEach(environment.getPropertySources()::addLast);
        var properties = Binder.get(environment).bind("rsdp.render", RenderProperties.class).get();
        assertEquals(8, properties.getScheduler().getMaxConcurrency());
        assertEquals(3, properties.getScheduler().getDefaultModelConcurrency());
        assertEquals(0, properties.getScheduler().getQueueCapacity());
        assertEquals(120, properties.getScheduler().getQueueTimeoutSeconds());
        var gateway = Binder.get(environment).bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        var registry = new RenderImageModelRegistry(properties, factories, gateway);
        try {
            assertEquals(List.of("qwen-image-3.0", "qwen-image-3.0-pro", "MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed",
                "gemini-nano-banana-3"), new RenderImageModelResolver(registry).options().models());
            assertInstanceOf(DashScopeImageModel.class, registry.require("qwen-image-3.0"));
            assertInstanceOf(MiniMaxImageModel.class, registry.require("MiniMax-H3-Image"));
            assertInstanceOf(OpenAiImageModel.class, registry.require("gemini-nano-banana-3"));
            assertEquals("openAI", registry.require("gemini-nano-banana-3").option().format());
        } finally { registry.destroy(); }
    }

    @Test void defaultGatewaySelectsOneWholeConnection() throws Exception {
        var environment = new MockEnvironment();
        new YamlPropertySourceLoader().load("config", new ClassPathResource("application.yml"))
            .forEach(environment.getPropertySources()::addLast);
        var binder = Binder.get(environment);
        assertEquals("medium", binder.bind("rsdp.render", RenderProperties.class).get().getProductHotspots().getReasoningEffort());
        environment.setProperty("RSDP_RENDER_LOCATION_REASONING_EFFORT", "off");
        assertEquals("off", binder.bind("rsdp.render", RenderProperties.class).get().getProductHotspots().getReasoningEffort());
        java.util.function.Supplier<RenderProperties.Connection> connection = () -> binder.bind("rsdp.render", RenderProperties.class)
            .get().getOpenAi().getFirst().connection(binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get());
        assertEquals(new RenderProperties.Connection("https://ai2.tokenspace.net.cn", ""), connection.get());
        environment.setProperty("RSDP_RENDER_OPENAI_BASE_URL", "https://new.test");
        assertEquals(new RenderProperties.Connection("https://new.test", ""), connection.get());
        environment.setProperty("RSDP_RENDER_OPENAI_API_KEY", "new-key");
        assertEquals(new RenderProperties.Connection("https://new.test", "new-key"), connection.get());
        environment.setProperty("RSDP_RENDER_OPENAI_BASE_URL", "");
        assertEquals(new RenderProperties.Connection("https://ai2.tokenspace.net.cn", "new-key"), connection.get());
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        var model = rendering.getOpenAi().getFirst();
        model.setBaseUrl("https://dedicated.test");
        var sharedGateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        assertEquals(new RenderProperties.Connection("https://dedicated.test", ""), model.connection(sharedGateway));
        model.setApiKey("dedicated-key");
        assertEquals(new RenderProperties.Connection("https://dedicated.test", "dedicated-key"), model.connection(sharedGateway));
    }

    @Test void rejectsNonExactCdnHostsAndIncompatibleSharedGateway() {
        var properties = new RenderProperties();
        var config = model("direct", "shared", "one");
        properties.getMinimax().add(config);
        for (String invalid : List.of("*.example.test", "https://cdn.test", "host.test:443", "host.test/path", "user@host.test")) {
            config.setAllowedImageHosts(java.util.Set.of(invalid));
            assertThrows(IllegalArgumentException.class, () -> new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()));
        }
        config.setAllowedImageHosts(java.util.Set.of());
        config.setUseSharedOpenAiGateway(true);
        var rejected = assertThrows(IllegalArgumentException.class,
            () -> new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties()));
        assertTrue(rejected.getMessage().contains("OpenAI"));
    }

    @Test void formatNotHostSelectsModelAndInvalidConnectionsAreFiltered() {
        var properties = new RenderProperties();
        var open = model("chat", "shared", "one");
        open.setBaseUrl("https://shared.example.test");
        properties.getOpenAi().add(open);
        properties.getDashscope().add(model("native", "shared", "two"));
        var missing = model(null, "no-key", "one");
        missing.setApiKey("");
        properties.getDashscope().add(missing);
        properties.getMinimax().add(model(null, "invalid-address", "one"));
        var registry = new RenderImageModelRegistry(properties, factories, new OpenAiGatewayProperties());
        try {
            assertEquals(List.of("dashscope", "openAI"), registry.available().stream().map(RenderImageModel.Option::format).toList());
            assertInstanceOf(OpenAiImageModel.class, registry.require("chat"));
            assertInstanceOf(DashScopeImageModel.class, registry.require("native"));
            assertEquals("test-secret-one", registry.require("chat").settings().connection().apiKey());
            assertEquals("test-secret-two", registry.require("native").settings().connection().apiKey());
        } finally { registry.destroy(); }
    }
}
