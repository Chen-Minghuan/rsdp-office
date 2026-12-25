package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.QwenImageClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;
import java.util.Set;

public record DashScopeAdapter(QwenImageClient client) implements RenderImageModelAdapter {
    @Component
    public record Factory(RestTemplate http) implements RenderImageModelAdapter.Factory {
        public Set<String> protocols() { return Set.of("dashscope"); }
        public DashScopeAdapter connect(Connection connection) {
            return new DashScopeAdapter(new QwenImageClient(http, connection));
        }
    }

    public String protocol() { return "dashscope"; }
    public String platform() { return "百炼"; }
    public Capabilities capabilities() {
        return new Capabilities(false, false, false, true, true, Extension.DIRECT, true, false, 3);
    }
    public boolean available() { return client.available(); }
    public void requireConfigured(String model) { client.requireConfigured(model); }

    public Result submit(Request request) {
        JsonNode response = client.submit(request.model(), request.references(), request.prompt(), request.options());
        return Result.accepted(response.path("output").path("task_id").asText(), response.path("request_id").asText(null));
    }

    public Result poll(String taskId, String baseUrl) {
        JsonNode response = client.poll(taskId, baseUrl);
        JsonNode output = response.path("output");
        String status = output.path("task_status").asText();
        String requestId = response.path("request_id").asText(null);
        for (JsonNode choice : output.path("choices")) {
            for (JsonNode part : choice.path("message").path("content")) {
                if (part.hasNonNull("image")) return Result.polled(status, requestId, part.path("image").asText());
            }
        }
        return Result.polled(status, requestId, null);
    }

    public String download(RenderPreviewFiles files, String id, String url) { return files.download(id, url); }
}
