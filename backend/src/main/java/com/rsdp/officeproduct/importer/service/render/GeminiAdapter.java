package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import org.springframework.stereotype.Component;
import java.util.Set;

/** Adapter for the native gemini image-generation request format. */
public final class GeminiAdapter implements RenderImageModelAdapter {
    private final RenderImageProviderClient client;

    public GeminiAdapter(RenderImageProviderClient client) { this.client = client; }

    @Component
    public record Factory(ObjectMapper json) implements RenderImageModelAdapter.Factory {
        public Set<String> protocols() { return Set.of("gemini", "ttapi"); }
        public GeminiAdapter connect(Connection connection) {
            return new GeminiAdapter(new RenderImageProviderClient(connection, json));
        }
    }

    public String protocol() { return "gemini"; }
    public String platform() { return "gemini"; }
    public Capabilities capabilities() {
        return new Capabilities(true, true, true, false, false, Extension.NONE, false, false, 16);
    }
    public boolean available() { return client.available() && !client.usesOpenAiProtocol(); }
    public void requireConfigured(String model) {
        client.requireConfigured();
        if (client.usesOpenAiProtocol()) throw new com.rsdp.officeproduct.importer.common.BusinessException("gemini 协议要求使用原生接口地址");
    }
    public void execute(Runnable task) { client.execute(task); }
    public void close() { client.destroy(); }

    public Result submit(Request request) {
        var result = client.submit(request.model(), request.references(), request.prompt());
        return Result.accepted(result.jobId(), result.requestId());
    }

    public Result poll(String taskId, String baseUrl) {
        var result = client.poll(taskId);
        return Result.polled(result.status(), null, result.imageUrl());
    }

    public String download(RenderPreviewFiles files, String id, String url) {
        return files.downloadTtapi(id, url, client.base());
    }
}
