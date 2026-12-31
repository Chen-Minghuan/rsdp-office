package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Purpose;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class MiniMaxImageModelTest {
    private final ObjectMapper json = new ObjectMapper();
    private final MiniMaxImageModel.Factory factory = new MiniMaxImageModel.Factory(json);
    private final MiniMaxImageModel client = model("https://api.minimax.cn/v1", "test-minimax");
    private MiniMaxImageModel model(String baseUrl, String key) {
        return model(baseUrl, key, "MiniMax-H3-Image");
    }

    private MiniMaxImageModel model(String baseUrl, String key, String name) {
        var config = new ModelConfig();
        config.setModelName(name);
        config.setBaseUrl(baseUrl);
        config.setApiKey(key);
        return factory.create(RenderImageModelRegistry.settings(factory, config));
    }

    @AfterEach void close() { client.close(); }

    private byte[] chat(String content) throws Exception {
        return json.writeValueAsBytes(Map.of("choices", List.of(Map.of("message", Map.of("content", content)))));
    }

    @ParameterizedTest
    @CsvSource({
        "MiniMax-H3-Image, SPACE, office-render-h3",
        "MiniMax-H3-Image, BUNDLE, office-bundle-h3",
        "MiniMax-H3-Image-Highspeed, SPACE, office-render-h3-fast",
        "MiniMax-H3-Image-Highspeed, BUNDLE, office-bundle-h3-fast"
    })
    void magpieWrapsTheNativeImageEditForEachBusiness(String name, Purpose purpose, String group) throws Exception {
        try (var routed = model(OfficeMagpie.BASE, "office-key", name);
             var direct = model("https://api.minimax.io/v1", "test-minimax", name)) {
            assertTrue(routed.available());
            var references = List.of(new byte[]{1,2,3});
            var request = routed.request(references, " 保持家具位置\n", purpose);
            assertEquals(OfficeMagpie.BASE + "/chat/completions", request.uri().toString());
            assertEquals("Bearer office-key", request.headers().firstValue("Authorization").orElseThrow());
            assertEquals(615, request.timeout().orElseThrow().toSeconds());
            var body = RenderImageHttpClientTest.body(request);
            assertEquals("group/" + group, body.path("model").textValue());
            assertTrue(body.path("stream").isBoolean());
            assertFalse(body.path("stream").booleanValue());
            assertEquals(1, body.path("messages").size());
            assertEquals("user", body.at("/messages/0/role").textValue());
            var envelope = json.readTree(body.at("/messages/0/content").textValue());
            assertEquals("office-minimax-v1", envelope.path("protocol").textValue());
            assertEquals("edit", envelope.path("op").textValue());
            var nativeRequest = direct.request(references, " 保持家具位置\n", purpose);
            assertEquals("https://api.minimax.io/v1/images/edits", nativeRequest.uri().toString());
            assertEquals(RenderImageHttpClientTest.body(nativeRequest), envelope.path("body"));
            assertEquals(name, envelope.at("/body/model").textValue());
            assertFalse(body.toString().contains("office-key"));
        }
    }

    @Test void magpieRequiresAnExactEndpointAndSupportedModel() {
        try (var wrong = model(OfficeMagpie.BASE + "/other", "office-key");
             var missing = model(OfficeMagpie.BASE, "");
             var unknown = model(OfficeMagpie.BASE, "office-key", "custom")) {
            for (var invalid : List.of(wrong, missing, unknown)) {
                assertFalse(invalid.available());
                assertThrows(BusinessException.class, invalid::requireConfigured);
            }
        }
    }

    @Test void magpieDecodesInlineEditsAndPreservesProviderErrorsWithoutDiagnostics() throws Exception {
        try (var routed = model(OfficeMagpie.BASE, "office-key")) {
            var image = routed.decode(200, chat("""
                {"request_id":"minimax-123","data":[{"b64_json":"AQID"}]}
                """));
            assertEquals("minimax-123", image.requestId());
            assertArrayEquals(new byte[]{1,2,3}, image.png());
            for (int status : List.of(401, 429, 422, 502)) {
                var direct = assertThrows(BusinessException.class, () -> client.decode(status, new byte[0]));
                var failed = assertThrows(BusinessException.class, () -> routed.decode(200,
                    chat(json.writeValueAsString(Map.of("officeStatus", status)))));
                assertEquals(direct.getMessage(), failed.getMessage());
            }
            var failure = assertThrows(BusinessException.class, () -> routed.decode(200, chat("private-diagnostics")));
            assertFalse(failure.getMessage().contains("private-diagnostics"));
            assertThrows(BusinessException.class, () -> routed.decode(200, chat("""
                {"data":[{"error":{"message":"provider refused"},"b64_json":"AQID"}]}
                """)));
            assertThrows(BusinessException.class, () -> routed.decode(200, """
                {"data":[{"b64_json":"AQID"}]}
                """.getBytes(StandardCharsets.UTF_8)));
        }
    }

    @Test void editsImagesUsingTheOfficialEndpointAndSeparateKey() throws Exception {
        try (var missing = model(client.base(), "");
             var wrong = model("https://example.com/v1", "test-minimax")) {
            assertThrows(BusinessException.class, missing::requireConfigured);
            assertThrows(BusinessException.class, wrong::requireConfigured);
        }
        var request=client.request(List.of(new byte[]{1,2,3})," 保持家具位置\n");
        assertEquals(" 保持家具位置\n", RenderImageHttpClientTest.body(request).path("prompt").asText());
        assertEquals("https://api.minimax.cn/v1/images/edits",request.uri().toString());
        assertEquals("POST",request.method());
        assertEquals("Bearer test-minimax",request.headers().firstValue("Authorization").orElseThrow());
        assertTrue(request.timeout().orElseThrow().toSeconds()>600);
    }

    @Test void acceptsInlineImageAndRejectsPerImageErrors() {
        var result=client.decode(200,"""
            {"request_id":"minimax-123","data":[{"b64_json":"AQID"}]}
            """.getBytes(StandardCharsets.UTF_8));
        assertEquals("minimax-123",result.requestId());
        assertArrayEquals(new byte[]{1,2,3},result.png());
        assertThrows(BusinessException.class,()->client.decode(200,"""
            {"data":[{"error":{"message":"provider refused"}}]}
            """.getBytes(StandardCharsets.UTF_8)));
        assertThrows(BusinessException.class,()->client.decode(401,new byte[0]));
    }
}
