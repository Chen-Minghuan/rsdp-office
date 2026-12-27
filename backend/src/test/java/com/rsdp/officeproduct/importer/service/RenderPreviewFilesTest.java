package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.service.render.OpenAiImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry;
import com.rsdp.officeproduct.importer.service.render.TtapiImageModel;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RenderPreviewFilesTest {
    @TempDir Path directory;

    @Test void downloadFailuresDistinguishTemporaryNetworkAndStorageFromInvalidContent() throws Exception {
        var properties = new RenderProperties();
        properties.setStorageDirectory(directory.toString());
        var http = mock(HttpClient.class);
        HttpResponse<byte[]> response = mock(HttpResponse.class);
        when(http.<byte[]>sendAsync(any(), any())).thenReturn(CompletableFuture.completedFuture(response));
        String url = "https://relay.test/image?sig=private-signature";
        try (var files = new RenderPreviewFiles(properties, http)) {
            for (int status : List.of(401, 403, 404, 410, 408, 429, 503)) {
                when(response.statusCode()).thenReturn(status);
                var failure = assertThrows(RenderPreviewFiles.DownloadFailure.class,
                    () -> files.download("token", url, "relay.test"::equals));
                assertEquals(status == 408 || status == 429 || status == 503, failure.retryable());
                assertFalse(failure.getMessage().contains("private-signature"));
            }
            when(response.statusCode()).thenReturn(200);
            when(response.body()).thenReturn(new byte[]{1, 2, 3}, image("png"));
            assertFalse(assertThrows(RenderPreviewFiles.DownloadFailure.class,
                () -> files.download("token", url, "relay.test"::equals)).retryable());
            files.download("token", url, "relay.test"::equals);
            assertFalse(Files.exists(directory.resolve("published.png")));
            RenderImageCodec.validatePng(files.read(files.publishDownload("token", "published")));
            assertFalse(Files.exists(directory.resolve("token.png")));
            assertTrue(assertThrows(RenderPreviewFiles.DownloadFailure.class,
                () -> files.publishDownload("missing", "published")).retryable());
            when(http.<byte[]>sendAsync(any(), any())).thenReturn(CompletableFuture.failedFuture(new java.net.http.HttpTimeoutException(url)));
            var timeout = assertThrows(RenderPreviewFiles.DownloadFailure.class, () -> files.download("token", url, "relay.test"::equals));
            assertTrue(timeout.retryable());
            assertFalse(timeout.getMessage().contains("private-signature"));
        }
    }

    @Test void onlyDirectModelDownloadsTtapiCdnWithoutCredentials() throws Exception {
        var properties = new RenderProperties();
        properties.setStorageDirectory(directory.toString());
        var definition = new RenderProperties.ModelConfig();
        definition.setModelName("shared");
        definition.setBaseUrl("https://relay.test");
        definition.setApiKey("test");
        var chat = new OpenAiImageModel.Factory(new ObjectMapper());
        var direct = new TtapiImageModel.Factory(new ObjectMapper());
        var http = mock(HttpClient.class);
        String url = "https://cdn.ttapi.io/image.jpg";
        HttpResponse<byte[]> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(200);
        when(response.body()).thenReturn(image("jpg"));
        when(http.<byte[]>sendAsync(any(), any())).thenReturn(CompletableFuture.completedFuture(response));
        try (var files = new RenderPreviewFiles(properties, http);
             var openAi = chat.create(RenderImageModelRegistry.settings(chat, definition));
             var ttapi = direct.create(RenderImageModelRegistry.settings(direct, definition))) {
            assertThrows(BusinessException.class, () -> openAi.download(files, "chat", url));
            for (String invalid : List.of("http://cdn.ttapi.io/a", "https://cdn.ttapi.io:444/a", "https://user@relay.test/a",
                "https://cdn.ttapi.io.other.test/a", "https://other.test/a")) {
                assertThrows(BusinessException.class, () -> ttapi.download(files, "direct", invalid));
            }
            verifyNoInteractions(http);
            var result = files.read(ttapi.download(files, "direct", url));
            RenderImageCodec.validatePng(result);
            verify(http).sendAsync(argThat(request -> request.uri().toString().equals(url) && request.headers().map().isEmpty()), any());
            byte[] png = image("png");
            assertArrayEquals(png, files.read(files.savePngResult("original", png)));
        }
        verify(http).close();
    }

    @Test void rejectsMalformedWrongFormatOversizedBytesAndExcessivePixels() throws Exception {
        assertThrows(BusinessException.class, () -> RenderImageCodec.toPng(new byte[]{1}));
        assertThrows(BusinessException.class, () -> RenderImageCodec.validatePng(image("jpg")));
        assertThrows(BusinessException.class, () -> RenderImageCodec.toPng(new byte[20_000_001]));
        byte[] huge = image("png");
        ByteBuffer.wrap(huge).putInt(16, 5000).putInt(20, 5000);
        assertTrue(assertThrows(BusinessException.class, () -> RenderImageCodec.toPng(huge)).getMessage().contains("分辨率"));
    }

    private byte[] image(String format) throws Exception {
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), format, output);
        return output.toByteArray();
    }
}
