package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.vision.*;
import org.junit.jupiter.api.Test;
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
    private final ObjectNode route = json.createObjectNode().put("modelName", BANANA);
    private final RestTemplate http = new RestTemplate();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
    private final List<VisionModel.Factory> factories = List.of(new OpenAiVisionModel.Factory(http, json));

    private RenderLocationModelResolver resolver() {
        return new RenderLocationModelResolver(render, new VisionModelResolver(new VisionModelRegistry(vision, factories)));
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
            .andExpect(header("Authorization", "Bearer " + key)).andExpect(headerDoesNotExist("TT-API-KEY"))
            .andExpect(jsonPath("$.model").value(name))
            .andRespond(withSuccess("""
                {"choices":[{"finish_reason":"stop","message":{"content":"{}"}}]}
                """, MediaType.APPLICATION_JSON));
    }

    @Test void bindsIndependentVisionAndDrawingGatewaysFromApplicationYaml() throws Exception {
        var environment = new MockEnvironment();
        new YamlPropertySourceLoader().load("config", new ClassPathResource("application.yml"))
            .forEach(environment.getPropertySources()::addLast);
        var binder = Binder.get(environment);
        assertEquals("", binder.bind("rsdp.render", RenderProperties.class).get().getProductHotspots().getModelId());
        environment.getPropertySources().addFirst(new SystemEnvironmentPropertySource("systemEnvironment", Map.of(
            "RSDP_RENDER_LOCATION_MODEL_ID", "gemini-hydrogen", "RSDP_VISION_OPENAI_MODEL", "other-vl",
            "RSDP_VISION_OPENAI_API_KEY", "vision-secret", "RSDP_VISION_OPENAI_BASE_URL", "https://vision.test",
            "RSDP_RENDER_OPENAI_API_KEY", "drawing-secret", "RSDP_RENDER_OPENAI_BASE_URL", "https://drawing.test")));
        var properties = binder.bind("rsdp.vision", VisionProperties.class).get();
        var rendering = binder.bind("rsdp.render", RenderProperties.class).get();
        assertEquals("drawing-secret", properties.getOpenAiApiKey());
        assertEquals("https://drawing.test", properties.getOpenAiBaseUrl());
        assertFalse(properties.toString().contains("vision-secret"));
        var models = new VisionModelResolver(new VisionModelRegistry(properties, factories));
        assertThrows(VisionFailure.class, () -> models.resolve("qwen-vision"));
        var resolver = new RenderLocationModelResolver(rendering, models);
        var model = resolver.resolve("unrelated", route);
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
            var model = resolver.resolve(BANANA, route);
            assertSame(model, resolver.resolve("other", route));
            assertEquals(id, model.id());
            model.recognize(new VisionRequest("test", List.of(new byte[120]), 512, 0, "off"));
        }
        for (var id : List.of("removed", "disabled", "partial", "insecure", "no-url")) {
            render.getProductHotspots().setModelId(id);
            var failure = assertThrows(VisionFailure.class, () -> resolver.resolve(BANANA, route));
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
        assertThrows(IllegalStateException.class, () -> new VisionModelRegistry(vision, List.of(factories.getFirst(), factories.getFirst())));
    }

    @Test void legacyRoutesUseMatchingOpenAiGatewayAndWholeConnection() {
        gateway(null, "", "").setLegacyConnection(new RenderProperties.Connection("https://legacy.test/", "legacy-key"));
        gateway("studio", "https://studio.test", "studio-key");
        gateway("disabled", "https://disabled.test", "key").setEnabled(false);
        gateway("other", "https://other.test", "key").setModelName("other");
        gateway("insecure", "http://insecure.test", "key");
        gateway("partial", "https://new.test", "").setLegacyConnection(new RenderProperties.Connection("https://old.test", "old"));
        var resolver = resolver();
        for (String id : List.of("removed", "disabled", "other", "insecure", "partial")) {
            assertThrows(VisionFailure.class, () -> resolver.resolve(id, route));
        }
        expect("https://studio.test", "studio-key", "gemini-4-hydrogen");
        expect("https://legacy.test", "legacy-key", "gemini-4-hydrogen");
        var request = new VisionRequest("test", List.of(new byte[120]), 512, 0, "off");
        resolver.resolve("studio", route).recognize(request);
        assertEquals(BANANA, resolver.resolve("direct", route.put("protocol", "gemini")).id());
        resolver.resolve("direct", route.put("format", "ttapi")).recognize(request);
        server.verify();
    }

    @Test void missingLegacyGatewayReportsGatewayIdAndSkipsNullModelName() {
        render.getOpenAi().add(new RenderProperties.ModelConfig());
        render.getOpenAi().add(new RenderProperties.ModelConfig());
        var resolver = resolver();
        for (var r : List.of(route.deepCopy().put("format", "ttapi"), route.deepCopy().put("format", "gemini"))) {
            var failure = assertThrows(VisionFailure.class, () -> resolver.resolve("missing-render", r));
            assertEquals("UNAVAILABLE", failure.getMessage());
            assertEquals(BANANA, failure.report().path("modelId").asText());
            assertEquals(LEGACY_MODEL_NAME, failure.report().path("requestedModel").asText());
            assertEquals("openAI", failure.report().path("protocol").asText());
        }
        var openAiMissing = assertThrows(VisionFailure.class, () -> resolver.resolve("missing-render", route));
        assertEquals("missing-render", openAiMissing.report().path("modelId").asText());
        assertEquals(LEGACY_MODEL_NAME, openAiMissing.report().path("requestedModel").asText());
    }
}
