package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class TtapiImageClientTest {
    private final RenderProperties properties = new RenderProperties();
    private final TtapiImageClient client = new TtapiImageClient(properties, new ObjectMapper());

    @Test void defaultsToTheConfiguredRelayAndSendsTheKeyHeader() {
        properties.getTtapi().setApiKey("test-ttapi");
        assertEquals("https://ai2.tokenspace.net.cn", properties.getTtapi().getBaseUrl());
        assertEquals("https://ai2.tokenspace.net.cn", client.base());
        var request = client.generationRequest(List.of(new byte[]{1, 2, 3}), "保持布局");
        assertEquals("https://ai2.tokenspace.net.cn/gemini/image/generate", request.uri().toString());
        assertEquals("POST", request.method());
        assertEquals("test-ttapi", request.headers().firstValue("TT-API-KEY").orElseThrow());
    }

    @Test void overridesTheBaseUrlAndTrimsTrailingSlashes() {
        properties.getTtapi().setApiKey("test-ttapi");
        properties.getTtapi().setBaseUrl("https://relay.example.test/proxy/");
        assertEquals("https://relay.example.test/proxy", client.base());
        var request = client.generationRequest(List.of(new byte[]{1}), "保持布局");
        assertEquals("https://relay.example.test/proxy/gemini/image/generate", request.uri().toString());
    }

    @Test void requiresAKeyAndValidHttpsBaseUrl() {
        assertThrows(BusinessException.class, client::requireConfigured);
        properties.getTtapi().setApiKey("test-ttapi");
        properties.getTtapi().setBaseUrl("http://relay.example.test");
        assertFalse(client.available());
        assertThrows(BusinessException.class, client::requireConfigured);
        properties.getTtapi().setBaseUrl("not a url");
        assertThrows(BusinessException.class, client::requireConfigured);
        properties.getTtapi().setBaseUrl("https://relay.example.test");
        assertTrue(client.available());
        assertDoesNotThrow(client::requireConfigured);
    }

    @Test void selectsOpenAiProtocolForRelaysAndTtapiProtocolForOfficialHosts() {
        assertEquals("auto", properties.getTtapi().getProtocol());
        assertTrue(client.openAiMode());
        assertEquals("https://ai2.tokenspace.net.cn/v1/chat/completions", client.openAiEndpoint());

        properties.getTtapi().setBaseUrl("https://api.ttapi.org");
        assertFalse(client.openAiMode());

        properties.getTtapi().setProtocol("openai");
        assertTrue(client.openAiMode());

        properties.getTtapi().setBaseUrl("https://ai2.tokenspace.net.cn/v1/");
        assertEquals("https://ai2.tokenspace.net.cn/v1/chat/completions", client.openAiEndpoint());
        properties.getTtapi().setProtocol("ttapi");
        assertFalse(client.openAiMode());
    }

    @Test void buildsOpenAiChatCompletionsRequestWithBearerKeyAndNoTtapiHeader() throws Exception {
        properties.getTtapi().setApiKey(" test-openai-key ");
        var request = client.openAiRequest(List.of(new byte[]{1, 2, 3}, new byte[]{4, 5}), "保持布局");
        assertEquals("https://ai2.tokenspace.net.cn/v1/chat/completions", request.uri().toString());
        assertEquals("POST", request.method());
        assertEquals("Bearer test-openai-key", request.headers().firstValue("Authorization").orElseThrow());
        assertTrue(request.headers().firstValue("TT-API-KEY").isEmpty());
        assertEquals("application/json", request.headers().firstValue("Content-Type").orElseThrow());
        assertThrows(BusinessException.class, () -> client.openAiRequest(List.of(), "保持布局"));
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
