package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import org.springframework.stereotype.Component;

public record OpenAiImageModel(RenderImageModel.Settings settings, RenderImageProviderClient client) implements RenderImageModel {
    @Component public record Factory(ObjectMapper json) implements RenderImageModel.Factory {
        public String format() { return "openAI"; }
        public Capabilities supported() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, true, 16); }
        public OpenAiImageModel create(Settings settings) {
            return new OpenAiImageModel(settings, new RenderImageProviderClient(settings.connection(), json));
        }
    }
    public String platform() { return "openAI"; }
    public boolean available() { return client.available(); }
    public void requireConfigured() { client.requireConfigured(); }
    public String download(RenderPreviewFiles files, String id, String url) { return files.downloadTtapi(id, url, client.base()); }
    public void execute(Runnable task) { client.execute(task); }
    public void close() { client.destroy(); }
    public Result submit(Request request) {
        validate(request);
        var result = client.generateOpenAi(settings.modelName(), request.references(), request.prompt());
        return Result.generated(result.requestId(), result.png(), result.imageUrl());
    }
}
