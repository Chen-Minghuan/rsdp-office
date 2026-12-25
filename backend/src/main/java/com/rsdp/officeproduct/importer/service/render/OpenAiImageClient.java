package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import org.springframework.stereotype.Component;
import java.util.Set;

public final class OpenAiImageClient implements RenderImageClient {
    private final RenderImageProviderClient client;
    public OpenAiImageClient(RenderImageProviderClient client) { this.client = client; }
    @Component public record Factory(ObjectMapper json) implements RenderImageClient.Factory {
        public Set<String> formats() { return Set.of("openai", "openAI", "auto"); }
        public OpenAiImageClient create(Connection connection) { return new OpenAiImageClient(new RenderImageProviderClient(connection, json)); }
    }
    public String format() { return "openAI"; }
    public String platform() { return "openAI"; }
    public Capabilities capabilities() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, true, 16); }
    public boolean available() { return client.available() && client.usesOpenAiProtocol(); }
    public void requireConfigured(String model) { client.requireConfigured(); if (!client.usesOpenAiProtocol()) throw new BusinessException("openAI 协议要求使用兼容接口地址"); }
    public void execute(Runnable task) { client.execute(task); }
    public void close() { client.destroy(); }
    public Result submit(Request request) { var result = client.generateOpenAi(request.model(), request.references(), request.prompt()); return Result.generated(result.requestId(), result.png(), result.imageUrl()); }
}
