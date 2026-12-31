package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Purpose;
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

class OpenAiImageClientTest {
    private static final String MODEL = "gemini-nano-banana-3";
    private final OpenAiImageClient client = new OpenAiImageClient(
        new Connection("https://ai2.tokenspace.net.cn", " test-relay "), new ObjectMapper(),
        List.of("ai2.tokenspace.net.cn", "cdn.example.test", "relay.test")::contains);

    @AfterEach void close() { client.close(); }

    @Test void magpieRewritesOnlyNanoBananaWireModelAndKeepsImageUrlValidation() throws Exception {
        try (var routed = new OpenAiImageClient(new Connection(OfficeMagpie.BASE, "office-key"), new ObjectMapper(),
                "ai2.tokenspace.net.cn"::equals)) {
            var request = routed.openAiRequest(MODEL, List.of(new byte[]{1}), "前厅");
            assertEquals(OfficeMagpie.BASE + "/chat/completions", request.uri().toString());
            var body = RenderImageHttpClientTest.body(request);
            assertEquals("group/office-render-nb3", body.get("model").asText());
            var bundle = routed.openAiRequest(MODEL, List.of(new byte[]{1}), "前厅", Purpose.BUNDLE);
            assertEquals("group/office-bundle-nb3", RenderImageHttpClientTest.body(bundle).get("model").asText());
            var direct = client.openAiRequest(MODEL, List.of(new byte[]{1}), "前厅", Purpose.BUNDLE);
            assertEquals(MODEL, RenderImageHttpClientTest.body(direct).get("model").asText());
            assertFalse(body.get("stream").booleanValue());
            assertEquals("data:image/png;base64,AQ==", body.at("/messages/0/content/1/image_url/url").asText());
            var other = routed.openAiRequest("unrelated-model", List.of(new byte[]{1}), "前厅");
            assertEquals("unrelated-model", RenderImageHttpClientTest.body(other).get("model").asText());
            String url = "https://ai2.tokenspace.net.cn/result.png";
            String response = "{\"data\":[{\"url\":\"" + url + "\"}]}";
            assertEquals(url, routed.decodeOpenAi(200, response.getBytes(StandardCharsets.UTF_8), null).imageUrl());
            assertThrows(BusinessException.class, () -> routed.decodeOpenAi(200,
                response.replace("ai2.tokenspace.net.cn", "unrelated.test").getBytes(StandardCharsets.UTF_8), null));
        }
    }

    @Test void requiresAKeyAndValidHttpsBaseUrl() {
        for (var connection : List.of(new Connection("https://relay.test", ""), new Connection("http://relay.example.test", "test"),
                new Connection("not a url", "test"))) {
            try (var invalid = new OpenAiImageClient(connection, new ObjectMapper())) {
                assertFalse(invalid.available());
                assertThrows(BusinessException.class, invalid::requireConfigured);
            }
        }
        assertTrue(client.available());
        assertDoesNotThrow(client::requireConfigured);
    }

    @Test void openAiEndpointDoesNotDuplicateVersion() {
        try (var official = new OpenAiImageClient(new Connection("https://relay.test/v1/", "test"), new ObjectMapper())) {
            var request = official.openAiRequest(MODEL, List.of(new byte[]{1}), "布局");
            assertEquals("https://relay.test/v1/chat/completions", request.uri().toString());
        }
    }

    @Test void buildsOpenAiChatCompletionsRequestWithBearerKey() throws Exception {
        String prompt = " 保持布局\n输出画面比例：横向 3:2。\n";
        var request = client.openAiRequest(MODEL, List.of(new byte[]{1, 2, 3}, new byte[]{4, 5}), prompt);
        assertEquals("https://ai2.tokenspace.net.cn/v1/chat/completions", request.uri().toString());
        assertEquals("POST", request.method());
        assertEquals("Bearer test-relay", request.headers().firstValue("Authorization").orElseThrow());
        assertEquals(300, request.timeout().orElseThrow().toSeconds());
        var payload = RenderImageHttpClientTest.body(request);
        assertEquals(prompt, payload.at("/messages/0/content/0/text").asText());
        assertEquals("data:image/png;base64,AQID", payload.at("/messages/0/content/1/image_url/url").asText());
        assertEquals("data:image/png;base64,BAU=", payload.at("/messages/0/content/2/image_url/url").asText());
        assertEquals(MODEL, payload.path("model").asText());
        assertEquals(3, payload.at("/messages/0/content").size());
        assertFalse(payload.has("refer_images") || payload.has("sync_return"));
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

    @Test void prefersValidInlineAcrossNodesAndFallsBackToUrl() throws Exception {
        String encoded = Base64.getEncoder().encodeToString(jpeg(9, 6));
        String remote = "https://relay.test/expired.png";
        for (String body : List.of(
            "{\"data\":[{\"url\":\"" + remote + "\",\"b64_json\":\"" + encoded + "\"}]}",
            "{\"choices\":[{\"message\":{\"content\":\"" + remote + "\"}}],\"data\":[{}, {\"inline_data\":{\"data\":\"" + encoded + "\"}}]}",
            "{\"choices\":[{\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"" + remote + "\"},{\"type\":\"text\",\"text\":\"data:image/jpeg;base64," + encoded + "\"}]}}]}",
            "{\"choices\":[{\"message\":{\"content\":\"![img](" + remote + ") data:image/jpeg;base64," + encoded + "\"}}]}")) {
            var result = client.decodeOpenAi(200, body.getBytes(StandardCharsets.UTF_8), null);
            assertNotNull(result.png());
            assertNull(result.imageUrl());
        }
        var fallback = client.decodeOpenAi(200, ("{\"data\":[{\"b64_json\":\"broken\",\"url\":\"https://elsewhere.test/image\"},{\"url\":\"" + remote + "\"}]}")
            .getBytes(StandardCharsets.UTF_8), null);
        assertEquals(remote, fallback.imageUrl());
    }

    @Test void rejectsUnsafeRequestIdsAndNeverEchoesGatewayDetails() {
        String detail = "private-prompt https://relay.test/image?signature=private";
        byte[] body = ("{\"error\":{\"message\":\"" + detail + "\"}}").getBytes(StandardCharsets.UTF_8);
        for (int status : List.of(200, 400, 413, 422, 500, 502)) {
            var failure = assertThrows(BusinessException.class, () -> client.decodeOpenAi(status,body,null));
            assertFalse(failure.getMessage().contains("private"));
        }
        var invalid = ("{\"id\":\"" + detail + "\",\"data\":[{\"url\":\"https://relay.test/img\"}]}").getBytes(StandardCharsets.UTF_8);
        assertEquals("valid-request_1", client.decodeOpenAi(200,invalid,"valid-request_1").requestId());
        assertNull(client.decodeOpenAi(200,invalid,"x".repeat(129)).requestId());
    }

    @Test void rejectsHtmlErrorStatusesAndTextOnlyResponses() {
        var html = assertThrows(BusinessException.class, () -> client.decodeOpenAi(200, "<!doctype html><html></html>".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(html.getMessage().contains("OpenAI"));

        var unauthorized = assertThrows(BusinessException.class, () -> client.decodeOpenAi(401, "{}".getBytes(StandardCharsets.UTF_8), null));
        assertTrue(unauthorized.getMessage().contains("鉴权失败"));

        var badRequest = assertThrows(BusinessException.class, () -> client.decodeOpenAi(400,
            "{\"error\":{\"message\":\"model not allowed\"}}".getBytes(StandardCharsets.UTF_8), null));
        assertFalse(badRequest.getMessage().contains("model not allowed"));
        assertTrue(badRequest.getMessage().contains("拒绝"));

        var refusal = assertThrows(BusinessException.class, () -> client.decodeOpenAi(200,
            "{\"choices\":[{\"message\":{\"content\":\"抱歉，无法生成该图片\"}}]}".getBytes(StandardCharsets.UTF_8), null));
        assertFalse(refusal.getMessage().contains("抱歉"));
        assertTrue(refusal.getMessage().contains("有效图片"));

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
