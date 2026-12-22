package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MiniMaxImageClientTest {
    private final RenderProperties properties = new RenderProperties();
    private final MiniMaxImageClient client = new MiniMaxImageClient(properties,new ObjectMapper());

    @AfterEach void close() { client.destroy(); }

    @Test void editsImagesUsingTheOfficialEndpointAndSeparateKey() {
        properties.setApiKey("not-the-minimax-key");
        assertThrows(BusinessException.class,client::requireConfigured);
        properties.getMiniMax().setApiKey("test-minimax");
        var request=client.request("MiniMax-H3-Image",List.of(new byte[]{1,2,3}),"保持家具位置");
        assertEquals("https://api.minimax.cn/v1/images/edits",request.uri().toString());
        assertEquals("POST",request.method());
        assertEquals("Bearer test-minimax",request.headers().firstValue("Authorization").orElseThrow());
        assertTrue(request.timeout().orElseThrow().toSeconds()>600);
        properties.getMiniMax().setBaseUrl("https://example.com/v1");
        assertThrows(BusinessException.class,client::requireConfigured);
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
