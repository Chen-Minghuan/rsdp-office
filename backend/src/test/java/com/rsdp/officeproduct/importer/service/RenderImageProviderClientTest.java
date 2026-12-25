package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class RenderImageProviderClientTest {
    private static final String MODEL = "gemini-nano-banana-3";
    private final RenderImageProviderClient client = new RenderImageProviderClient(
        new Connection("https://ai2.tokenspace.net.cn", " test-ttapi "), new ObjectMapper());

    @AfterEach void close() { client.destroy(); }

    @Test void defaultsToTheConfiguredRelayAndSendsTheKeyHeader() {
        assertEquals("https://ai2.tokenspace.net.cn", client.base());
        var request = client.geminiRequest(MODEL, List.of(new byte[]{1, 2, 3}), "保持布局");
        assertEquals("https://ai2.tokenspace.net.cn/gemini/image/generate", request.uri().toString());
        assertEquals("POST", request.method());
        assertEquals("test-ttapi", request.headers().firstValue("TT-API-KEY").orElseThrow());
    }

    @Test void overridesTheBaseUrlAndTrimsTrailingSlashes() {
        var relay = new RenderImageProviderClient(new Connection("https://relay.example.test/proxy/", "test"), new ObjectMapper());
        try {
            assertEquals("https://relay.example.test/proxy", relay.base());
            var request = relay.geminiRequest(MODEL, List.of(new byte[]{1}), "保持布局");
            assertEquals("https://relay.example.test/proxy/gemini/image/generate", request.uri().toString());
        } finally { relay.destroy(); }
    }

    @Test void requiresAKeyAndValidHttpsBaseUrl() {
        for (var connection : List.of(new Connection(client.base(), ""), new Connection("http://relay.example.test", "test"),
                new Connection("not a url", "test"))) {
            var invalid = new RenderImageProviderClient(connection, new ObjectMapper());
            try {
                assertFalse(invalid.available());
                assertThrows(BusinessException.class, invalid::requireConfigured);
            } finally { invalid.destroy(); }
        }
        assertTrue(client.available());
        assertDoesNotThrow(client::requireConfigured);
    }

    @Test void openAiEndpointDoesNotDuplicateVersionOrSwitchOnOfficialHost() {
        assertEquals("https://ai2.tokenspace.net.cn/v1/chat/completions", client.openAiEndpoint());
        var official = new RenderImageProviderClient(new Connection("https://api.ttapi.org/v1/", "test"), new ObjectMapper());
        try {
            assertEquals("https://api.ttapi.org/v1/chat/completions", official.openAiEndpoint());
        } finally { official.destroy(); }
    }

    @Test void buildsOpenAiChatCompletionsRequestWithBearerKeyAndNoTtapiHeader() throws Exception {
        var request = client.openAiRequest(MODEL, List.of(new byte[]{1, 2, 3}, new byte[]{4, 5}), "保持布局");
        assertEquals("https://ai2.tokenspace.net.cn/v1/chat/completions", request.uri().toString());
        assertEquals("POST", request.method());
        assertEquals("Bearer test-ttapi", request.headers().firstValue("Authorization").orElseThrow());
        assertTrue(request.headers().firstValue("TT-API-KEY").isEmpty());
        assertEquals("application/json", request.headers().firstValue("Content-Type").orElseThrow());
        assertThrows(BusinessException.class, () -> client.openAiRequest(MODEL, List.of(), "保持布局"));
    }

    @Test void decodesMarkdownBase64JpegIntoPng() throws Exception {
        byte[] jpg = jpeg(12, 8);
        String b64 = Base64.getEncoder().encodeToString(jpg);
        String body = "{\"id\":\"chatcmpl-123\",\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":\"![image](data:image/jpeg;base64," + b64 + ")\"}}]}";
        var result = client.decodeOpenAi(200, body.getBytes(StandardCharsets.UTF_8), "header-id");
        assertEquals("chatcmpl-123", result.requestId());
        assertNull(result.imageUrl());
        assertNotNull(result.png());
        var readers = ImageIO.getImageReaders(ImageIO.createImageInputStream(new ByteArrayInputStream(result.png())));
        assertTrue(readers.hasNext());
        var reader = readers.next();
        try (var stream = ImageIO.createImageInputStream(new ByteArrayInputStream(result.png()))) {
            reader.setInput(stream);
            assertEquals("png", reader.getFormatName().toLowerCase());
            assertEquals(12, reader.getWidth(0));
            assertEquals(8, reader.getHeight(0));
        } finally { reader.dispose(); }
    }

    @Test void decodesImageArrayContentPartsAndDataB64Variants() throws Exception {
        var fromImages = client.decodeOpenAi(200, ("{\"id\":\"c1\",\"choices\":[{\"message\":{\"images\":[{\"type\":\"image_url\",\"image_url\":{\"url\":\"https://ai2.tokenspace.net.cn/img/a.png\"}}]}}]}").getBytes(StandardCharsets.UTF_8), null);
        assertNull(fromImages.png());
        assertEquals("https://ai2.tokenspace.net.cn/img/a.png", fromImages.imageUrl());

        var fromContentArray = client.decodeOpenAi(200, ("{\"choices\":[{\"message\":{\"content\":[{\"type\":\"image_url\",\"image_url\":{\"url\":\"https://cdn.example.test/b.png\"}}]}}]}").getBytes(StandardCharsets.UTF_8), "req-h");
        assertEquals("https://cdn.example.test/b.png", fromContentArray.imageUrl());
        assertEquals("req-h", fromContentArray.requestId());

        String b64 = Base64.getEncoder().encodeToString(jpeg(6, 4));
        var fromB64Json = client.decodeOpenAi(200, ("{\"data\":[{\"b64_json\":\"" + b64 + "\"}]}").getBytes(StandardCharsets.UTF_8), null);
        assertNotNull(fromB64Json.png());
    }

    @Test void rejectsHtmlErrorStatusesAndTextOnlyResponses() {
        var html = assertThrows(BusinessException.class, () -> client.decodeOpenAi(200, "<!doctype html><html></html>".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(html.getMessage().contains("OpenAI"));

        var unauthorized = assertThrows(BusinessException.class, () -> client.decodeOpenAi(401, "{}".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(unauthorized.getMessage().contains("鉴权失败"));

        var badRequest = assertThrows(BusinessException.class, () -> client.decodeOpenAi(400,
            "{\"error\":{\"message\":\"model not allowed\"}}".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(badRequest.getMessage().contains("model not allowed"));

        var refusal = assertThrows(BusinessException.class, () -> client.decodeOpenAi(200,
            "{\"choices\":[{\"message\":{\"content\":\"抱歉，无法生成该图片\"}}]}".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(refusal.getMessage().contains("抱歉"));

        var insecureUrl = assertThrows(BusinessException.class, () -> client.decodeOpenAi(200,
            "{\"choices\":[{\"message\":{\"content\":\"![image](http://insecure.test/a.png)\"}}]}".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(insecureUrl.getMessage().contains("图片地址格式"));
    }

    private static byte[] jpeg(int width, int height) throws Exception {
        var image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        var out = new ByteArrayOutputStream();
        ImageIO.write(image, "jpg", out);
        return out.toByteArray();
    }
}
