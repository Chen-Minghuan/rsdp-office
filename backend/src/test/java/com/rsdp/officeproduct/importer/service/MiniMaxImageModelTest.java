package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.ModelConfig;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelRegistry;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MiniMaxImageModelTest {
    private final MiniMaxImageModel.Factory factory = new MiniMaxImageModel.Factory(new ObjectMapper());
    private final MiniMaxImageModel client = model("https://api.minimax.cn/v1", "test-minimax");
    private MiniMaxImageModel model(String baseUrl, String key) {
        var config = new ModelConfig();
        config.setModelName("MiniMax-H3-Image");
        config.setBaseUrl(baseUrl);
        config.setApiKey(key);
        return factory.create(RenderImageModelRegistry.settings(factory, config));
    }

    @AfterEach void close() { client.close(); }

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
