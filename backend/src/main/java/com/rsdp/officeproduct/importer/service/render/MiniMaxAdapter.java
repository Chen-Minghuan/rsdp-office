package com.rsdp.officeproduct.importer.service.render;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.MiniMaxImageClient;
import org.springframework.stereotype.Component;
import java.util.Set;

public record MiniMaxAdapter(MiniMaxImageClient client) implements RenderImageModelAdapter {
    @Component
    public record Factory(ObjectMapper json) implements RenderImageModelAdapter.Factory {
        public Set<String> protocols() { return Set.of("minimax"); }
        public MiniMaxAdapter connect(Connection connection) {
            return new MiniMaxAdapter(new MiniMaxImageClient(connection, json));
        }
    }

    public String protocol() { return "minimax"; }
    public String platform() { return "MiniMax"; }
    public Capabilities capabilities() {
        return new Capabilities(true, true, true, false, false, Extension.AUTOMATIC, false, true, 3);
    }
    public int leaseMinutes() { return 12; }
    public boolean available() { return client.available(); }
    public void requireConfigured(String model) { client.requireConfigured(); }
    public void execute(Runnable task) { client.execute(task); }
    public void close() { client.destroy(); }

    public Result submit(Request request) {
        var result = client.generate(request.model(), request.references(), request.prompt());
        return Result.generated(result.requestId(), result.png(), null);
    }
}
