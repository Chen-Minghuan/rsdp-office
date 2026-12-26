package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.springframework.stereotype.Component;

public record GeminiImageModel(RenderImageModel.Settings settings, RenderImageProviderClient client) implements RenderImageModel {
    @Component public record Factory(ObjectMapper json) implements RenderImageModel.Factory {
        public String format() { return "gemini"; }
        public Capabilities supported() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, false, 16); }
        public GeminiImageModel create(Settings settings) {
            return new GeminiImageModel(settings, new RenderImageProviderClient(settings.connection(), json));
        }
    }
    public String platform() { return "gemini"; }
    public boolean available() { return client.available(); }
    public void requireConfigured() { client.requireConfigured(); }
    public void close() { client.destroy(); }
    public Result submit(Request request) {
        validate(request);
        var result = client.submit(settings.modelName(), request.references(), request.prompt());
        return Result.accepted(result.jobId(), result.requestId());
    }
    public Result poll(String taskId) {
        var result = client.poll(taskId);
        return Result.polled(result.status(), null, result.imageUrl());
    }
    public String download(RenderPreviewFiles files, String id, String url) { return files.downloadTtapi(id, url, client.base()); }
}
