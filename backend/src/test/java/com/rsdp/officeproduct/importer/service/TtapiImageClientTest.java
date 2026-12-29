package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import org.junit.jupiter.api.Test;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TtapiImageClientTest {
    @Test void usesOnlyTtapiHeadersAndAsynchronousFields() throws Exception {
        try (var client = new TtapiImageClient(new Connection("https://relay.test/proxy/", " test "), new ObjectMapper())) {
            var request = client.submitRequest("shared", List.of(new byte[]{1}), " 保持布局\n");
            assertEquals("https://relay.test/proxy/gemini/image/generate", request.uri().toString());
            assertEquals(35, request.timeout().orElseThrow().toSeconds());
            assertEquals("POST", request.method());
            assertEquals("test", request.headers().firstValue("TT-API-KEY").orElseThrow());
            assertTrue(request.headers().firstValue("Authorization").isEmpty());
            var body = RenderImageHttpClientTest.body(request);
            assertEquals(" 保持布局\n", body.path("prompt").asText());
            assertFalse(body.has("messages"));
            assertEquals("shared", body.path("model").asText());
            assertEquals("data:image/png;base64,AQ==", body.at("/refer_images/0").asText());
            assertFalse(body.path("sync_return").asBoolean(true));
        }
    }

    @Test void submitsOnceAndMapsRemoteStatesAndInvalidResponses() {
        try (var client = spy(new TtapiImageClient(new Connection("https://api.ttapi.org", "test"), new ObjectMapper()))) {
            doReturn(reply(200, "{\"status\":\"SUCCESS\",\"data\":{\"jobId\":\"job-1\"}}"),
                reply(200, "{\"status\":\"ON_QUEUE\"}"), reply(200, "{\"status\":\"IN_PROGRESS\"}"),
                reply(200, "{\"status\":\"SUCCESS\",\"data\":{\"image_url\":\"https://cdn.ttapi.io/result\"}}"),
                reply(400, "{\"message\":\"\\\"jobId\\\" not found.\"}"), reply(200, "<html>"))
                .when(client).send(any());
            assertEquals(new TtapiImageClient.Submission("job-1", "trace"), client.submit("shared", List.of(new byte[]{1}), "布局"));
            assertEquals("PENDING", client.poll("job-1").status());
            assertEquals("RUNNING", client.poll("job-1").status());
            assertEquals(new TtapiImageClient.Result("SUCCEEDED", "https://cdn.ttapi.io/result"), client.poll("job-1"));
            assertEquals("UNKNOWN", client.poll("job-1").status());
            assertThrows(BusinessException.class, () -> client.poll("job-1"));
            assertThrows(BusinessException.class, () -> client.poll("bad&id"));
            verify(client, times(5)).send(argThat((HttpRequest request) -> request.method().equals("GET")
                && request.uri().toString().equals("https://api.ttapi.org/gemini/image/fetch?jobId=job-1")
                && request.headers().firstValue("TT-API-KEY").orElseThrow().equals("test")
                && request.headers().firstValue("Authorization").isEmpty()));
        }
    }

    private HttpResponse<byte[]> reply(int status, String body) {
        HttpResponse<byte[]> response = mock(HttpResponse.class);
        when(response.statusCode()).thenReturn(status);
        when(response.headers()).thenReturn(HttpHeaders.of(Map.of("TTAPI-Request-Id", List.of("trace")), (name, value) -> true));
        when(response.body()).thenReturn(body.getBytes(StandardCharsets.UTF_8));
        return response;
    }
}
