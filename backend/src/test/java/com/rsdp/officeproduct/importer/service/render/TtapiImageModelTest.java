package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;
import com.rsdp.officeproduct.importer.service.TtapiImageClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TtapiImageModelTest {
    @Test void submitsTtapiJobThenPollsAndDownloadsUsingSubmittedGateway() {
        var http = mock(TtapiImageClient.class);
        var files = mock(RenderPreviewFiles.class);
        var input = new RenderImageModel.Request(List.of(new byte[]{1}), "布局", new GenerationParameters(false, null));
        String base = "https://relay.example.test";
        String url = base + "/image.png";
        when(http.submit("native", input.references(), input.prompt())).thenReturn(new TtapiImageClient.Submission("job", "req"));
        when(http.poll("job")).thenReturn(new TtapiImageClient.Result("SUCCEEDED", url));
        when(files.download(eq("preview"), eq(url), argThat(policy -> policy.test("relay.example.test")
            && policy.test("cdn.ttapi.io") && policy.test("cloudflarer2.ttapi.io")
            && !policy.test("cdn.ttapi.io.example.test")))).thenReturn("saved.png");
        var config = new com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig();
        config.setModelName("native");
        config.setBaseUrl(base);
        var settings = RenderImageModelRegistry.settings(new TtapiImageModel.Factory(null), config);
        try (var client = new TtapiImageModel(settings, http)) {
            assertEquals(RenderImageModel.ExecutionMode.REMOTE_ASYNC, client.option().executionMode());
            assertFalse(client.option().canDeferDownload());
            var result = client.submit(input);
            assertEquals(RenderImageModel.Result.accepted("job", "req"), result);
            var done = client.poll(result.taskId());
            assertEquals(RenderImageModel.Status.SUCCEEDED, done.status());
            assertEquals("saved.png", client.download(files, "preview", done.imageUrl()));
        }
        verify(http).close();
    }
}
