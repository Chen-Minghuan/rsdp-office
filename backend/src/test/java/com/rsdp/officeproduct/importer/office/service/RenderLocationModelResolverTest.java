package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.FloorPlanVisionClient;
import com.rsdp.officeproduct.importer.service.vision.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.http.MediaType;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class RenderLocationModelResolverTest {
    private static final String BANANA = "gemini-nano-banana-3";
    private static final String LEGACY_MODEL_NAME = "gemini-4-hydrogen";
    private final RenderProperties render = new RenderProperties();
    private final VisionProperties vision = new VisionProperties();
    private final ObjectMapper json = new ObjectMapper();
    private final RestTemplate http = new RestTemplate();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
    private final List<VisionModel.Factory> factories = List.of(new OpenAiVisionModel.Factory(http, json));

    private RenderLocationModelResolver resolver() {
        return new RenderLocationModelResolver(render,
            new VisionModelResolver(new VisionModelRegistry(vision, new OpenAiGatewayProperties(), factories)), new OpenAiGatewayProperties());
    }

    private RenderProperties.ModelConfig gateway(String id, String base, String key) {
        var config = new RenderProperties.ModelConfig();
        config.setModelName(BANANA);
        config.setModelId(id);
        config.setBaseUrl(base);
        config.setApiKey(key);
        render.getOpenAi().add(config);
        return config;
    }

    private VisionProperties.ModelConfig instance(String id, String url, String key) {
        var config = new VisionProperties.ModelConfig();
        config.setModelName("custom-vl");
        config.setModelId(id);
        config.setBaseUrl(url);
        config.setApiKey(key);
        return config;
    }

    private void expect(String url, String key, String name) {
        server.expect(requestTo(url + "/v1/chat/completions"))
            .andExpect(header("Authorization", "Bearer " + key))
            .andExpect(jsonPath("$.model").value(name))
            .andRespond(withSuccess("""
                {"choices":[{"finish_reason":"stop","message":{"content":"{}"}}]}
                """, MediaType.APPLICATION_JSON));
    }

    private MockEnvironment applicationEnvironment() throws Exception {
        var environment = new MockEnvironment();
        new YamlPropertySourceLoader().load("config", new ClassPathResource("application.yml"))
            .forEach(environment.getPropertySources()::addLast);
        return environment;
    }

    @Test void magpieLayoutModelsKeepTheirRealNamesAndCannotUseTheLocationCredential() throws Exception {
        var url = "https://magpie-office.internal:8443";
        var environment = applicationEnvironment()
            .withProperty("RSDP_RENDER_LOCATION_MODEL_ID", "magpie-location")
            .withProperty("RSDP_MAGPIE_LOCATION_ENABLED", "true")
            .withProperty("RSDP_MAGPIE_LOCATION_BASE_URL", url + "/v1")
            .withProperty("RSDP_MAGPIE_LOCATION_KEY", "location-key")
            .withProperty("RSDP_RENDER_OPENAI_BASE_URL", url + "/v1")
            .withProperty("RSDP_RENDER_OPENAI_API_KEY", "business-key")
            .withProperty("RSDP_MAGPIE_LAYOUT_QWEN_ENABLED", "true")
            .withProperty("RSDP_VISION_MODEL", "qwen3-vl-plus")
            .withProperty("DASHSCOPE_BASE_URL", url + "/v1")
            .withProperty("DASHSCOPE_API_KEY", "business-key");
        var binder = Binder.get(environment);
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        var gateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var models = new VisionModelResolver(new VisionModelRegistry(properties, gateway, factories));
        var layouts = models.layoutReferenceModels();
        assertEquals(List.of("gemini-hydrogen", "qwen-vision"), layouts.stream().map(VisionModel::id).toList());
        assertEquals(List.of("gemini-4-hydrogen", "qwen3-vl-plus"),
            layouts.stream().map(m -> m.settings().modelName()).toList());
        expect(url, "business-key", "group/office-layout-hydrogen");
        expect(url, "business-key", "group/office-layout");
        expect(url, "location-key", "group/office-location");
        layouts.getFirst().recognize(new VisionRequest("JSON", List.of(new byte[120]), 32768, 0, "low"));
        layouts.getLast().recognize(new VisionRequest("JSON", List.of(new byte[120]), 6000, 0, "off"));
        new RenderLocationModelResolver(rendering, models, gateway).resolve(BANANA)
            .recognize(new VisionRequest("JSON", List.of(new byte[120]), 16384, 0, "medium"));
        server.verify();
    }

    @Test void magpieRoutesLocationOnlyAndUsesItsOwnKey() throws Exception {
        var environment = applicationEnvironment()
            .withProperty("RSDP_RENDER_LOCATION_MODEL_ID", "magpie-location")
            .withProperty("RSDP_MAGPIE_LOCATION_ENABLED", "true")
            .withProperty("RSDP_MAGPIE_LOCATION_BASE_URL", "https://magpie.test:8443/v1")
            .withProperty("RSDP_MAGPIE_LOCATION_KEY", "pilot-key")
            .withProperty("RSDP_NANO_BANANA_BASE_URL", "https://render.test/v1")
            .withProperty("RSDP_NANO_BANANA_API_KEY", "render-key")
            .withProperty("RSDP_RENDER_OPENAI_API_KEY", "shared-key");
        var binder = Binder.get(environment);
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        var gateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var models = new VisionModelResolver(new VisionModelRegistry(properties, gateway, factories));
        var resolver = new RenderLocationModelResolver(rendering, models, gateway);
        assertEquals(List.of("gemini-hydrogen"), models.layoutReferenceModels().stream().map(VisionModel::id).toList());
        assertEquals("shared-key", models.resolve("gemini-hydrogen").settings().apiKey());
        assertEquals("render-key", rendering.getOpenAi().getFirst().connection(gateway).apiKey());
        assertEquals("magpie-location", resolver.resolve(BANANA).id());
        expect("https://magpie.test:8443", "pilot-key", "group/office-location");
        resolver.resolve(BANANA).recognize(new VisionRequest("test", List.of(new byte[120]), 512, 0, "medium"));
        server.verify();
        environment.setProperty("RSDP_MAGPIE_LOCATION_KEY", "");
        var missing = binder.bind("rsdp.vision", VisionProperties.class).get();
        var unavailable = new VisionModelResolver(new VisionModelRegistry(missing, gateway, factories));
        assertThrows(VisionFailure.class, () -> unavailable.resolve("magpie-location"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "https://shared.test/v1"})
    void defaultHydrogenSharesRenderAndDrawingGateway(String configuredAddress) throws Exception {
        var environment = applicationEnvironment().withProperty("RSDP_RENDER_OPENAI_API_KEY", "shared-key")
            .withProperty("RSDP_RENDER_OPENAI_BASE_URL", configuredAddress);
        var binder = Binder.get(environment);
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var gateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        var connection = rendering.getOpenAi().getFirst().connection(gateway);
        assertEquals(gateway.connection(), connection);
        var drawings = new FloorPlanVisionClient(http, properties, json, gateway);
        assertEquals(List.of("gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"), drawings.modelOptions().models());
        assertEquals("gemini-hydrogen", rendering.getProductHotspots().getModelId());
        assertFalse(gateway.toString().contains("shared-key"));

        var resolver = new RenderLocationModelResolver(rendering,
            new VisionModelResolver(new VisionModelRegistry(properties, gateway, factories)), gateway);
        var model = resolver.resolve("another-render-model");
        assertEquals("gemini-hydrogen", model.id());
        assertEquals(connection.apiKey(), model.settings().apiKey());
        assertEquals(connection.baseUrl(), model.settings().baseUrl());
        expect(connection.baseUrl().replaceFirst("/v1$", ""), connection.apiKey(), LEGACY_MODEL_NAME);
        model.recognize(new VisionRequest("test", List.of(new byte[120]), 512, 0, "off"));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {"BASE_URL", "API_KEY"})
    void partialDedicatedConnectionDoesNotBorrowSharedCredentials(String suffix) throws Exception {
        var environment = applicationEnvironment().withProperty("RSDP_RENDER_OPENAI_API_KEY", "shared-key")
            .withProperty("RSDP_RENDER_OPENAI_BASE_URL", "https://shared.test")
            .withProperty("RSDP_VISION_OPENAI_" + suffix, "BASE_URL".equals(suffix) ? "https://dedicated.test" : "dedicated-key");
        var binder = Binder.get(environment);
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var gateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        var models = new VisionModelResolver(new VisionModelRegistry(properties, gateway, factories));
        assertThrows(VisionFailure.class, () -> models.resolve("gemini-hydrogen"));
        server.verify();
    }

    @Test void explicitlyBlankLocationModelUsesTheConfiguredRenderInstance() throws Exception {
        var environment = applicationEnvironment().withProperty("RSDP_RENDER_OPENAI_API_KEY", "shared-key")
            .withProperty("RSDP_RENDER_OPENAI_BASE_URL", "https://shared.test");
        var binder = Binder.get(environment);
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var gateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        var models = new VisionModelResolver(new VisionModelRegistry(properties, gateway, factories));
        var connection = rendering.getOpenAi().getFirst().connection(gateway);
        var drawings = new FloorPlanVisionClient(http, properties, json, gateway);
        assertEquals(List.of("gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"), drawings.modelOptions().models());
        assertEquals("https://shared.test", connection.baseUrl());
        assertEquals("shared-key", connection.apiKey());
        assertEquals(connection.baseUrl(), models.resolve("gemini-hydrogen").settings().baseUrl());
        assertEquals(connection.apiKey(), models.resolve("gemini-hydrogen").settings().apiKey());
        environment.setProperty("RSDP_RENDER_LOCATION_MODEL_ID", "");
        var legacyRendering = binder.bind("rsdp.render", RenderProperties.class).get();
        var legacyModel = new RenderLocationModelResolver(legacyRendering, models, gateway).resolve(BANANA);
        assertEquals(connection.baseUrl(), legacyModel.settings().baseUrl());
        assertEquals(connection.apiKey(), legacyModel.settings().apiKey());
    }

    @Test void bindsIndependentVisionAndDrawingGatewaysFromApplicationYaml() throws Exception {
        var environment = applicationEnvironment();
        var binder = Binder.get(environment);
        environment.getPropertySources().addFirst(new SystemEnvironmentPropertySource("systemEnvironment", Map.of(
            "RSDP_RENDER_LOCATION_MODEL_ID", "gemini-hydrogen", "RSDP_VISION_OPENAI_MODEL", "other-vl",
            "RSDP_VISION_OPENAI_API_KEY", "vision-secret", "RSDP_VISION_OPENAI_BASE_URL", "https://vision.test",
            "RSDP_RENDER_OPENAI_API_KEY", "drawing-secret", "RSDP_RENDER_OPENAI_BASE_URL", "https://drawing.test")));
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        assertFalse(properties.toString().contains("vision-secret"));
        var gateway = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
        assertEquals("drawing-secret", gateway.connection().apiKey());
        assertEquals("https://drawing.test", gateway.connection().baseUrl());
        var models = new VisionModelResolver(new VisionModelRegistry(properties, gateway, factories));
        assertThrows(VisionFailure.class, () -> models.resolve("qwen-vision"));
        var resolver = new RenderLocationModelResolver(rendering, models, gateway);
        var model = resolver.resolve("unrelated");
        assertEquals("gemini-hydrogen", model.id());
        assertFalse(model.toString().contains("vision-secret"));
        expect("https://vision.test", "vision-secret", "other-vl");
        model.recognize(new VisionRequest("test", List.of(new byte[120]), 512, 0, "off"));
        server.verify();
    }

    @Test void explicitSelectionReusesBoundInstancesAndNeverFallsBack() {
        gateway(null, "https://render.test", "render-key");
        var first = instance(null, "https://first.test", "first-key");
        var second = instance("studio", "https://second.test", "second-key");
        var disabled = instance("disabled", "https://disabled.test", "key");
        disabled.setEnabled(false);
        vision.getModels().put("open-ai", List.of(first, second, disabled, instance("partial", "https://new.test", ""),
            instance("insecure", "http://invalid.test", "key"), instance("no-url", "", "secret")));
        var resolver = resolver();
        second.setApiKey("changed");
        expect("https://first.test", "first-key", "custom-vl");
        expect("https://second.test", "second-key", "custom-vl");
        for (var id : List.of("custom-vl", "studio")) {
            render.getProductHotspots().setModelId(id);
            var model = resolver.resolve(BANANA);
            assertSame(model, resolver.resolve("other"));
            assertEquals(id, model.id());
            model.recognize(new VisionRequest("test", List.of(new byte[120]), 512, 0, "off"));
        }
        for (var id : List.of("removed", "disabled", "partial", "insecure", "no-url")) {
            render.getProductHotspots().setModelId(id);
            var failure = assertThrows(VisionFailure.class, () -> resolver.resolve(BANANA));
            assertEquals("UNAVAILABLE", failure.getMessage());
            assertEquals(id, failure.report().path("modelId").asText());
            assertFalse(failure.report().toString().contains("secret"));
        }
        server.verify();
    }

    @Test void invalidRegistryStructureFailsAtStartup() {
        var config = instance(null, "https://gateway.test", "key");
        vision.getModels().put("open-ai", List.of(config, instance("custom-vl", "https://other.test", "key")));
        assertThrows(IllegalArgumentException.class, this::resolver);
        vision.getModels().put("open-ai", List.of(config));
        config.setModelName(" ");
        assertThrows(IllegalArgumentException.class, this::resolver);
        config.setModelName("custom-vl");
        config.setModelId("invalid id");
        assertThrows(IllegalArgumentException.class, this::resolver);
        config.setModelId("valid");
        vision.getModels().put("unsupported", List.of(config));
        assertThrows(IllegalArgumentException.class, this::resolver);
        assertThrows(IllegalStateException.class, () -> new VisionModelRegistry(vision, new OpenAiGatewayProperties(),
            List.of(factories.getFirst(), factories.getFirst())));
    }

    @Test void legacyRoutesUseMatchingOpenAiGatewayAndWholeConnection() {
        gateway(null, "https://default.test/", "default-key");
        gateway("studio", "https://studio.test", "studio-key");
        gateway("disabled", "https://disabled.test", "key").setEnabled(false);
        gateway("other", "https://other.test", "key").setModelName("other");
        gateway("insecure", "http://insecure.test", "key");
        gateway("partial", "https://new.test", "");
        var resolver = resolver();
        for (String id : List.of("removed", "disabled", "other", "insecure", "partial")) {
            assertThrows(VisionFailure.class, () -> resolver.resolve(id));
        }
        expect("https://studio.test", "studio-key", "gemini-4-hydrogen");
        expect("https://default.test", "default-key", "gemini-4-hydrogen");
        var request = new VisionRequest("test", List.of(new byte[120]), 512, 0, "off");
        resolver.resolve("studio").recognize(request);
        assertEquals(BANANA, resolver.resolve(BANANA).id());
        resolver.resolve(BANANA).recognize(request);
        server.verify();
    }

    @Test void missingLegacyGatewayReportsGatewayIdAndSkipsNullModelName() {
        render.getOpenAi().add(new RenderProperties.ModelConfig());
        render.getOpenAi().add(new RenderProperties.ModelConfig());
        var resolver = resolver();
        var openAiMissing = assertThrows(VisionFailure.class, () -> resolver.resolve("missing-render"));
        assertEquals("missing-render", openAiMissing.report().path("modelId").asText());
        assertEquals(LEGACY_MODEL_NAME, openAiMissing.report().path("requestedModel").asText());
    }
}
