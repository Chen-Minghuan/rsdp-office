package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import com.rsdp.officeproduct.importer.service.FloorPlanVisionClient;
import com.rsdp.officeproduct.importer.service.vision.VisionModel;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.vision.OpenAiVisionModel;
import com.rsdp.officeproduct.importer.service.vision.VisionModelRegistry;
import com.rsdp.officeproduct.importer.service.vision.VisionModelResolver;
import org.springframework.boot.Banner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.web.client.RestTemplate;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Deployment preflight only. Loads the image's Spring configuration without application beans or DB migrations. */
public final class LocationGatewayCheck {
    public static void main(String[] args) throws Exception {
        var app = new SpringApplication(LocationGatewayCheck.class);
        app.setWebApplicationType(WebApplicationType.NONE);
        app.setLogStartupInfo(false);
        app.setBannerMode(Banner.Mode.OFF);
        try (var context = app.run(args)) {
            var binder = Binder.get(context.getEnvironment());
            var render = binder.bind("rsdp.render", RenderProperties.class).get();
            var vision = binder.bind("rsdp.vision", VisionProperties.class).get();
            var shared = binder.bind("rsdp.open-ai-gateway", OpenAiGatewayProperties.class).get();
            var json = new ObjectMapper();
            var models = new VisionModelResolver(new VisionModelRegistry(vision, shared,
                List.of(new OpenAiVisionModel.Factory(new RestTemplate(), json))));
            var resolver = new RenderLocationModelResolver(render, models, shared);
            var settings = resolver.resolve("gemini-nano-banana-3").settings();
            var image = render.getOpenAi().stream().filter(m -> "gemini-nano-banana-3".equals(m.getModelName()))
                .findFirst().orElseThrow().connection(shared);
            var summary = binder.bind("rsdp.requirements-summary", RequirementsSummaryProperties.class).get();
            var structure = binder.bind("rsdp.space-structure", SpaceStructureProperties.class).get();
            var env = context.getEnvironment();
            var drawing = new FloorPlanVisionClient(new RestTemplate(), vision, json, shared).modelOptions();
            var layouts = models.layoutReferenceModels();
            String key = image.apiKey();
            if (!"magpie-location".equals(settings.id()) || !"group/office-location".equals(settings.modelName())
                || !OfficeMagpie.enabled(settings.baseUrl()) || settings.apiKey().isBlank() || key.equals(settings.apiKey())
                || !layouts.stream().map(VisionModel::id).toList().equals(List.of("gemini-hydrogen", "qwen-vision"))
                || !layouts.stream().map(m -> m.settings().modelName()).toList().equals(List.of("gemini-4-hydrogen", vision.getModel()))
                || layouts.stream().anyMatch(m -> !OfficeMagpie.enabled(m.settings().baseUrl()) || !key.equals(m.settings().apiKey()))
                || !drawing.models().equals(List.of("qwen4-max", "gemini-4-neon", "gpt-6.2-sol", "gpt-6.2-astra"))
                || !"gpt-6.2-astra".equals(drawing.defaultModel())
                || !"qwen3-vl-plus".equals(vision.getModel()) || !image.equals(shared.connection())
                || !render.getMinimax().stream().map(RenderProperties.ModelConfig::getModelName).toList()
                    .equals(List.of("MiniMax-H3-Image", "MiniMax-H3-Image-Highspeed"))
                || render.getMinimax().stream().anyMatch(m -> !m.isEnabled() || !image.equals(m.connection()))) {
                throw new IllegalStateException("测试站定位、图纸、摆位、H3 模型或内网连接配置错误");
            }
            if (key.isBlank() || !OfficeMagpie.enabled(image.baseUrl()) || !OfficeMagpie.enabled(vision.getBaseUrl())
                || !key.equals(vision.getApiKey()) || !OfficeMagpie.enabled(summary.getBaseUrl())
                || !key.equals(summary.getApiKey()) || !OfficeMagpie.enabled(structure.getBaseUrl())
                || !key.equals(structure.getApiKey()) || !OfficeMagpie.enabled(env.getProperty("rsdp.local-product-vectors.url"))
                || !key.equals(env.getProperty("rsdp.local-product-vectors.api-key"))
                || render.getDashscope().size() != 2 || render.getDashscope().stream().map(m -> m.connection())
                    .anyMatch(c -> !OfficeMagpie.enabled(c.baseUrl()) || !key.equals(c.apiKey()))) {
                throw new IllegalStateException("测试站业务模型必须使用 Magpie 内网及受限密钥");
            }
            var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
            checkCatalog(client, json, settings.apiKey(), Set.of(settings.modelName()));
            checkCatalog(client, json, key, OfficeMagpie.BUSINESS_GROUPS);
            System.out.println("Magpie preflight OK: TLS, isolated location key, "
                + OfficeMagpie.BUSINESS_GROUPS.size() + " business groups, 4 drawing, 2 layout, 5 render models, no direct credentials");
        }
    }

    private static void checkCatalog(HttpClient client, ObjectMapper json, String key, Set<String> expected) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(OfficeMagpie.BASE + "/models"))
            .timeout(Duration.ofSeconds(15)).header("Authorization", "Bearer " + key).GET().build();
        var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
        if (response.statusCode() != 200) throw new IllegalStateException("Magpie HTTP " + response.statusCode());
        var catalog = json.readTree(response.body()).path("data");
        var ids = new HashSet<String>();
        catalog.forEach(model -> ids.add(model.path("id").asText()));
        if (!catalog.isArray() || catalog.size() != expected.size() || !ids.equals(expected)) {
            throw new IllegalStateException("Magpie 测试密钥的授权与业务组不一致");
        }
    }
}
