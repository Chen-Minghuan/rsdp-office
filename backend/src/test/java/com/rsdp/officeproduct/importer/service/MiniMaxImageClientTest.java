package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class MiniMaxImageClientTest {
    private final MiniMaxImageClient.Factory factory = new MiniMaxImageClient.Factory(new ObjectMapper());
    private final MiniMaxImageClient client = factory.create(new Connection("https://api.minimax.cn/v1", "test-minimax"));

    @AfterEach void close() { client.close(); }

    @Test void editsImagesUsingTheOfficialEndpointAndSeparateKey() {
        try (var missing = factory.create(new Connection(client.base(), ""));
             var wrong = factory.create(new Connection("https://example.com/v1", "test-minimax"))) {
            assertThrows(BusinessException.class, missing::requireConfigured);
            assertThrows(BusinessException.class, wrong::requireConfigured);
        }
        var request=client.request("MiniMax-H3-Image",List.of(new byte[]{1,2,3}),"保持家具位置");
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
