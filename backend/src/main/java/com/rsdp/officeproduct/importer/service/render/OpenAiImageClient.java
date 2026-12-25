package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import org.springframework.stereotype.Component;
import java.util.Set;

public final class OpenAiImageClient implements RenderImageClient {
    private final RenderImageProviderClient client;
    public OpenAiImageClient(RenderImageProviderClient client) { this.client = client; }
    @Component public record Factory(ObjectMapper json) implements RenderImageClient.Factory {
        public Set<String> formats() { return Set.of("openAI"); }
        public OpenAiImageClient create(Connection connection) { return new OpenAiImageClient(new RenderImageProviderClient(connection, json)); }
    }
    public String format() { return "openAI"; }
    public String platform() { return "openAI"; }
    public Capabilities capabilities() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, true, 16); }
    public boolean available() { return client.available(); }
    public void requireConfigured(String model) { client.requireConfigured(); }
    public String download(RenderPreviewFiles files, String id, String url) { return files.downloadTtapi(id, url, client.base()); }
    public void execute(Runnable task) { client.execute(task); }
    public void close() { client.destroy(); }
    public Result submit(Request request) { var result = client.generateOpenAi(request.model(), request.references(), request.prompt()); return Result.generated(result.requestId(), result.png(), result.imageUrl()); }
}
