package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GeminiImageModelTest {
    @Test void submitsNativeJobThenPollsAndDownloadsUsingSubmittedGateway() {
        var http = mock(RenderImageProviderClient.class);
        var files = mock(RenderPreviewFiles.class);
        var input = new RenderImageModel.Request(List.of(new byte[]{1}), "布局", RenderGenerationOptions.baseline());
        String base = "https://relay.example.test";
        String url = base + "/image.png";
        when(http.base()).thenReturn(base);
        when(http.submit("native", input.references(), input.prompt())).thenReturn(new RenderImageProviderClient.Submission("job", "req"));
        when(http.poll("job")).thenReturn(new RenderImageProviderClient.Result("SUCCEEDED", url));
        when(files.downloadTtapi("preview", url, base)).thenReturn("saved.png");
        var config = new com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig();
        config.setModelName("native");
        var settings = RenderImageModelRegistry.settings(new GeminiImageModel.Factory(null), config);
        try (var client = new GeminiImageModel(settings, http)) {
            assertFalse(client.capabilities().background());
            var result = client.submit(input);
            assertEquals(RenderImageModel.Result.accepted("job", "req"), result);
            var done = client.poll(result.taskId());
            assertEquals(RenderImageModel.Status.SUCCEEDED, done.status());
            assertEquals("saved.png", client.download(files, "preview", done.imageUrl()));
        }
        verify(http).destroy();
    }
}
