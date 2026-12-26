package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.OpenAiImageClient;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Component;

public final class OpenAiImageModel implements RenderImageModel {
    private final Settings settings;
    private final OpenAiImageClient client;
    private final ThreadPoolTaskExecutor workers = new ThreadPoolTaskExecutor();

    OpenAiImageModel(Settings settings, OpenAiImageClient client) {
        this.settings = settings;
        this.client = client;
        workers.setThreadNamePrefix("openai-render-");
        workers.setCorePoolSize(2);
        workers.setMaxPoolSize(2);
        workers.setQueueCapacity(0);
        workers.setDaemon(true);
        workers.initialize();
    }

    @Component public record Factory(ObjectMapper json) implements RenderImageModel.Factory {
        public String format() { return "openAI"; }
        public Capabilities supported() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, true, 16); }
        public OpenAiImageModel create(Settings settings) {
            var client = new OpenAiImageClient(settings.connection(), json);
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
    public void execute(Runnable task) { workers.execute(task); }
    public void close() { workers.shutdown(); client.close(); }
    public Result submit(Request request) {
        validate(request);
        var result = client.generate(settings.modelName(), request.references(), request.prompt());
        return Result.generated(result.requestId(), result.png(), result.imageUrl());
    }
}
