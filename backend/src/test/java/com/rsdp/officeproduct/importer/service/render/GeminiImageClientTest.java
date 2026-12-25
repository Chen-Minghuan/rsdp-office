package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GeminiImageClientTest {
    @Test void submitsNativeJobThenPollsAndDownloadsUsingSubmittedGateway() {
        var http = mock(RenderImageProviderClient.class);
        var files = mock(RenderPreviewFiles.class);
        var input = new RenderImageClient.Request("native", List.of(new byte[]{1}), "布局", RenderGenerationOptions.baseline());
        String base = "https://relay.example.test";
        String url = base + "/image.png";
        when(http.base()).thenReturn(base);
        when(http.submit(input.model(), input.references(), input.prompt())).thenReturn(new RenderImageProviderClient.Submission("job", "req"));
        when(http.poll("job")).thenReturn(new RenderImageProviderClient.Result("SUCCEEDED", url));
        when(files.downloadTtapi("preview", url, base)).thenReturn("saved.png");
        try (var client = new GeminiImageClient(http)) {
            assertFalse(client.capabilities().background());
            var result = client.submit(input);
            assertEquals(RenderImageClient.Result.accepted("job", "req"), result);
            var done = client.poll(result.taskId(), base);
            assertEquals(RenderImageClient.Status.SUCCEEDED, done.status());
            assertEquals("saved.png", client.download(files, "preview", done.imageUrl()));
        }
        verify(http).destroy();
    }
}
