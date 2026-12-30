package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;
import com.rsdp.officeproduct.importer.service.OpenAiImageClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OpenAiImageModelTest {
    @Test void supportsBackgroundInlinePngAndUrlResultsUsingGatewayDownloadChecks() {
        var http = mock(OpenAiImageClient.class);
        var files = mock(RenderPreviewFiles.class);
        var input = new RenderImageModel.Request(List.of(new byte[]{1}), "布局", new GenerationParameters(false, null));
        String base = "https://api.ttapi.org";
        String url = base + "/image.png";
        byte[] png = {1, 2, 3};
        when(http.generate("chat", input.references(), input.prompt())).thenReturn(
            new OpenAiImageClient.Image("inline", png, null), new OpenAiImageClient.Image("remote", null, url));
        when(files.download(eq("preview"), eq(url), argThat(policy -> policy.test("api.ttapi.org")
            && !policy.test("cdn.ttapi.io") && !policy.test("cloudflarer2.ttapi.io")
            && policy.test("cdn.example.test") && !policy.test("sub.cdn.example.test")))).thenReturn("saved.png");
        var config = new com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig();
        config.setModelName("chat");
        config.setModelId("local");
        config.setBaseUrl(base);
        config.setAllowedImageHosts(java.util.Set.of("CDN.example.test"));
        var settings = RenderImageModelRegistry.settings(new OpenAiImageModel.Factory(null), config);
        try (var client = new OpenAiImageModel(settings, http)) {
            assertEquals(RenderImageModel.ExecutionMode.LOCAL_SYNC, client.option().executionMode());
            assertTrue(client.option().canDeferDownload());
            var inline = client.submit(input);
            assertEquals(RenderImageModel.DeliveryType.INLINE_PNG, inline.deliveryType());
            assertArrayEquals(png, inline.png());
            var remote = client.submit(input);
            assertEquals(RenderImageModel.Status.SUCCEEDED, remote.status());
            assertNull(remote.png());
            assertEquals(RenderImageModel.DeliveryType.REMOTE_URL, remote.deliveryType());
            assertEquals("saved.png", client.download(files, "preview", remote.imageUrl()));
        }
        verify(http).close();
    }
}
