package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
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
import java.util.List;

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
            if (!"magpie-location".equals(settings.id()) || !"group/office-location".equals(settings.modelName())
                || !"https://magpie-office.internal:8443/v1".equals(settings.baseUrl())
                || models.layoutReferenceModels().stream().anyMatch(m -> m.id().equals(settings.id()))
                || !image.validHttps() || image.apiKey().isBlank() || image.apiKey().equals(settings.apiKey())
                || "magpie-office.internal".equals(image.gatewayHost())) {
                throw new IllegalStateException("商品定位或独立生图连接配置错误");
            }
            var request = HttpRequest.newBuilder(URI.create(settings.baseUrl() + "/models"))
                .timeout(Duration.ofSeconds(15)).header("Authorization", "Bearer " + settings.apiKey()).GET().build();
            var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (response.statusCode() != 200) throw new IllegalStateException("Magpie HTTP " + response.statusCode());
            var catalog = json.readTree(response.body()).path("data");
            if (!catalog.isArray() || catalog.size() != 1 || !settings.modelName().equals(catalog.get(0).path("id").asText())) {
                throw new IllegalStateException("Magpie 测试密钥只能访问商品定位组");
            }
            System.out.println("Magpie preflight OK: group/office-location, TLS verified, separate render connection");
        }
    }
}
