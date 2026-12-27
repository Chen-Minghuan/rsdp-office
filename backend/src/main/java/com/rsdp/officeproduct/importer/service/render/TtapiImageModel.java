package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.service.TtapiImageClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.springframework.stereotype.Component;

public record TtapiImageModel(RenderImageModel.Settings settings, TtapiImageClient client) implements RenderImageModel {
    @Component public record Factory(ObjectMapper json) implements RenderImageModel.Factory {
        public String format() { return "ttapi"; }
        public ExecutionMode executionMode() { return ExecutionMode.REMOTE_ASYNC; }
        public Capabilities supported() { return new Capabilities(true, true, true, false, false, Extension.NONE, false, 16); }
        public TtapiImageModel create(Settings settings) {
            return new TtapiImageModel(settings, new TtapiImageClient(settings.connection(), json));
        }
    }
    public String platform() { return "TTAPI"; }
    public boolean available() { return client.available(); }
    public void requireConfigured() { client.requireConfigured(); }
    public void close() { client.close(); }
    public Result submit(Request request) {
        validate(request);
        var result = client.submit(settings.modelName(), request.references(), request.prompt());
        return Result.accepted(result.jobId(), result.requestId());
    }
    public Result poll(String taskId) {
        var result = client.poll(taskId);
        return Result.polled(result.status(), null, result.imageUrl());
    }
    public String download(RenderPreviewFiles files, String id, String url) {
        return files.download(id, url, host -> settings.allowsGatewayImage(host)
            || host.equals("cdn.ttapi.io") || host.equals("cloudflarer2.ttapi.io"));
    }
}
