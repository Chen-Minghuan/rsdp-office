package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class LocalProductEmbeddingClientTest {
    private static final ObjectMapper JSON = new ObjectMapper();

    private MockRestServiceServer bind(LocalProductEmbeddingClient client) {
        return MockRestServiceServer.bindTo((RestTemplate) ReflectionTestUtils.getField(client, "client")).build();
    }

    private String nativeResult(int dimensions) throws Exception {
        var vector = Collections.nCopies(dimensions, 0.5);
        return JSON.writeValueAsString(Map.of("output", Map.of("embeddings", List.of(Map.of("embedding", vector)))));
    }

    private String wrapped(String content) throws Exception {
        return JSON.writeValueAsString(Map.of("choices", List.of(Map.of("message", Map.of("content", content)))));
    }

    @Test void magpieEmbedsTextAndImageWithoutChangingModelOrVectorShape() throws Exception {
        var client = new LocalProductEmbeddingClient(OfficeMagpie.BASE, "office-key");
        var server = bind(client);
        var response = wrapped(nativeResult(1024));
        for (String field : List.of("text", "image")) {
            server.expect(requestTo(OfficeMagpie.BASE + "/chat/completions"))
                .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer office-key"))
                .andExpect(jsonPath("$.model").value("group/office-embedding"))
                .andExpect(jsonPath("$.stream").value(false))
                .andExpect(request -> {
                    var outer = JSON.readTree(((MockClientHttpRequest) request).getBodyAsBytes());
                    var operation = JSON.readTree(outer.at("/messages/0/content").textValue());
                    assertEquals("office-dashscope-v1", operation.get("protocol").textValue());
                    assertEquals("embed", operation.get("op").textValue());
                    assertEquals("multimodal-embedding-v1", operation.at("/body/model").textValue());
                    String value = operation.at("/body/input/contents/0/" + field).textValue();
                    if ("text".equals(field)) assertEquals("前厅", value);
                    else assertTrue(value.startsWith("data:image/webp;base64,"));
                }).andRespond(withSuccess(response, MediaType.APPLICATION_JSON));
        }
        assertEquals(1024, JSON.readTree(client.text("前厅")).size());
        assertEquals(1024, JSON.readTree(client.image(new byte[]{82,73,70,70,0,0,0,0,87,69,66,80})).size());
        server.verify();
    }

    @Test void invalidDimensionsAndMalformedEnvelopeAreRejectedWithoutExposingContent() throws Exception {
        var client = new LocalProductEmbeddingClient(OfficeMagpie.BASE, "office-key");
        var server = bind(client);
        server.expect(anything()).andRespond(withSuccess(wrapped(nativeResult(512)), MediaType.APPLICATION_JSON));
        server.expect(anything()).andRespond(withSuccess(wrapped("sensitive-response"), MediaType.APPLICATION_JSON));
        assertTrue(assertThrows(BusinessException.class, () -> client.text("前厅")).getMessage().contains("维度"));
        assertFalse(assertThrows(BusinessException.class, () -> client.text("前厅")).getMessage().contains("sensitive"));
        server.verify();
    }

    @Test void directConnectionUsesNativeEndpointAndBody() throws Exception {
        String url = "https://dashscope.aliyuncs.com/api/v1/services/embeddings/multimodal-embedding/multimodal-embedding";
        var client = new LocalProductEmbeddingClient(url, "test-key");
        var server = bind(client);
        server.expect(requestTo(url))
            .andExpect(jsonPath("$.model").value("multimodal-embedding-v1"))
            .andExpect(jsonPath("$.input.contents[0].text").value("前厅"))
            .andRespond(withSuccess(nativeResult(1024), MediaType.APPLICATION_JSON));
        assertEquals(1024, JSON.readTree(client.text("前厅")).size());
        server.verify();
    }
}
