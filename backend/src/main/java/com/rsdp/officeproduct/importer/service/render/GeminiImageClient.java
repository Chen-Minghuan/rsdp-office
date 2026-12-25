package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.springframework.stereotype.Component;
import java.util.Set;

public final class GeminiImageClient implements RenderImageClient {
    private final RenderImageProviderClient client;
    public GeminiImageClient(RenderImageProviderClient client) { this.client = client; }
    @Component public record Factory(ObjectMapper json) implements RenderImageClient.Factory {
        public Set<String> formats() { return Set.of("gemini", "ttapi"); }
        public GeminiImageClient create(Connection connection) { return new GeminiImageClient(new RenderImageProviderClient(connection, json)); }
    }
    public String format() { return "gemini"; }
    public String platform() { return "gemini"; }
    public Capabilities capabilities() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, false, 16); }
    public boolean available() { return client.available() && !client.usesOpenAiProtocol(); }
    public void requireConfigured(String model) { client.requireConfigured(); if (client.usesOpenAiProtocol()) throw new BusinessException("gemini 协议要求使用原生接口地址"); }
    public void execute(Runnable task) { client.execute(task); }
    public void close() { client.destroy(); }
    public Result submit(Request request) { var result = client.submit(request.model(), request.references(), request.prompt()); return Result.accepted(result.jobId(), result.requestId()); }
    public Result poll(String taskId, String baseUrl) { var result = client.poll(taskId); return Result.polled(result.status(), null, result.imageUrl()); }
    public String download(RenderPreviewFiles files, String id, String url) { return files.downloadTtapi(id, url, client.base()); }
}
