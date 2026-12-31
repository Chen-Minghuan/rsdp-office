package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.OpenAiImageClient;
import org.springframework.stereotype.Component;

public final class OpenAiImageModel implements RenderImageModel {
    private final Settings settings;
    private final OpenAiImageClient client;

    OpenAiImageModel(Settings settings, OpenAiImageClient client) {
        this.settings = settings;
        this.client = client;
    }

    @Component public record Factory(ObjectMapper json) implements RenderImageModel.Factory {
        public String format() { return "openAI"; }
        public ExecutionMode executionMode() { return ExecutionMode.LOCAL_SYNC; }
        public boolean supportsDeferredDownload() { return true; }
        public PromptProtocol promptProtocol() { return new PromptProtocol(true, false, 32_000); }
        public Capabilities supported() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, 16); }
        public OpenAiImageModel create(Settings settings) {
            var client = new OpenAiImageClient(settings.connection(), json, settings::allowsGatewayImage);
            try { return new OpenAiImageModel(settings, client); }
            catch (RuntimeException failure) { client.close(); throw failure; }
        }
    }
    public Settings settings() { return settings; }
    public String platform() { return "openAI"; }
    public boolean available() { return client.available(); }
    public void requireConfigured() { client.requireConfigured(); }
    public String download(RenderPreviewFiles files, String id, String url) {
        return files.download(id, url, settings::allowsGatewayImage);
    }
    public void close() { client.close(); }
    public Result submit(Request request) {
        validate(request);
        var result = client.generate(settings.modelName(), request.references(), request.prompt(), request.purpose());
        return Result.generated(result.requestId(), result.png(), result.imageUrl());
    }
}
