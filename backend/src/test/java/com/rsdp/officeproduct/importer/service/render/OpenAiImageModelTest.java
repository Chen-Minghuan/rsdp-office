package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.RenderImageProviderClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OpenAiImageModelTest {
    @Test void supportsBackgroundInlinePngAndUrlResultsUsingGatewayDownloadChecks() {
        var http = mock(RenderImageProviderClient.class);
        var files = mock(RenderPreviewFiles.class);
        var input = new RenderImageModel.Request(List.of(new byte[]{1}), "布局", RenderGenerationOptions.baseline());
        String base = "https://api.ttapi.org";
        String url = base + "/image.png";
        byte[] png = {1, 2, 3};
        when(http.base()).thenReturn(base);
        when(http.generateOpenAi("chat", input.references(), input.prompt())).thenReturn(
            new RenderImageProviderClient.OpenAiImage("inline", png, null), new RenderImageProviderClient.OpenAiImage("remote", null, url));
        when(files.downloadTtapi("preview", url, base)).thenReturn("saved.png");
        var config = new com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig();
        config.setModelName("chat");
        config.setModelId("local");
        var settings = RenderImageModelRegistry.settings(new OpenAiImageModel.Factory(null), config);
        try (var client = new OpenAiImageModel(settings, http)) {
            assertTrue(client.capabilities().background());
            var task = mock(Runnable.class);
            client.execute(task);
            verify(http).execute(task);
            assertArrayEquals(png, client.submit(input).png());
            var remote = client.submit(input);
            assertEquals(RenderImageModel.Status.SUCCEEDED, remote.status());
            assertNull(remote.png());
            assertEquals("saved.png", client.download(files, "preview", remote.imageUrl()));
        }
        verify(http).destroy();
    }
}
