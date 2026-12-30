package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.service.GeminiVisionClient.LocationFailure;
import com.rsdp.officeproduct.importer.service.GeminiVisionClient.Scope;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import java.net.SocketTimeoutException;
import java.util.Base64;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class GeminiVisionClientTest {
    private static final String BANANA = "gemini-nano-banana-3";
    private final RenderProperties properties = new RenderProperties();
    private final RestTemplate http = new RestTemplate();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
    private final ObjectMapper json = new ObjectMapper();
    private final GeminiVisionClient vision = new GeminiVisionClient(properties, http, json);
    private final List<byte[]> images = List.of(new byte[120], new byte[150]);

    private RenderProperties.ModelConfig gateway(String id, String base, String key) {
        var config = new RenderProperties.ModelConfig();
        config.setModelName(BANANA);
        config.setModelId(id);
        config.setBaseUrl(base);
        config.setApiKey(key);
        properties.getOpenAi().add(config);
        return config;
    }

    private String completion(String text) {
        var response = json.createObjectNode();
        response.putArray("choices").addObject().put("finish_reason", "stop").putObject("message").put("content", text);
        return response.toString();
    }

    @Test void usesSelectedOpenAiConnectionAndSendsOnlyVisionInputs() throws Exception {
        gateway(null, "https://other.test", "other");
        gateway("studio", "https://studio.test/api/v1/", " studio-key ");
        var response = json.readTree(completion("```json\n{\"items\":[{\"furnitureReferenceId\":\"F1\"}]}\n```"));
        response.withObject("").put("id", "request-1").put("model", "gemini-4-hydrogen-revision");
        server.expect(requestTo("https://studio.test/api/v1/chat/completions"))
            .andExpect(method(HttpMethod.POST)).andExpect(header("Authorization", "Bearer studio-key"))
            .andExpect(headerDoesNotExist("TT-API-KEY"))
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
            .andExpect(content().json("""
                {"model":"gemini-4-hydrogen","stream":false,"temperature":0,"max_tokens":16384,"reasoning_effort":"medium",
                 "response_format":{"type":"json_object"},"messages":[{"role":"user","content":[
                    {"type":"text","text":"定位 F1"},
                    {"type":"image_url","image_url":{"url":"data:image/png;base64,%s"}},
                    {"type":"image_url","image_url":{"url":"data:image/png;base64,%s"}}]}]}
                """.formatted(Base64.getEncoder().encodeToString(images.getFirst()),
                Base64.getEncoder().encodeToString(images.getLast())), true))
            .andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        var result = vision.locateProducts("studio", "定位 F1", images, Scope.VISION_FULL, 25);
        assertEquals("F1", result.at("/items/0/furnitureReferenceId").asText());
        assertEquals("gemini-4-hydrogen-revision", result.path("model").asText());
        assertEquals("request-1", result.path("providerRequestId").asText());
        server.verify();
    }

    @Test void inheritsWholeLegacyConnectionAndNormalizesMissingVersion() {
        properties.getProductHotspots().setReasoningEffort("off");
        gateway(null, "", "").setLegacyConnection(new RenderProperties.Connection("https://legacy.test/", "legacy-key"));
        server.expect(requestTo("https://legacy.test/v1/chat/completions"))
            .andExpect(header("Authorization", "Bearer legacy-key"))
            .andExpect(jsonPath("$.reasoning_effort").doesNotExist())
            .andExpect(jsonPath("$.max_tokens").value(8192))
            .andRespond(withSuccess(completion("{\"items\":[]}"), MediaType.APPLICATION_JSON)
                .header("x-oneapi-request-id", "gateway-id"));
        var result = vision.locateProducts(BANANA, "定位", images, Scope.VISION_REGION, 5);
        assertEquals("gemini-4-hydrogen", result.path("model").asText());
        assertEquals("gateway-id", result.path("providerRequestId").asText());
        server.verify();
    }

    @Test void doesNotSendToDisabledUnrelatedInsecureOrIncompleteGateways() {
        gateway(null, "https://default.test", "default");
        gateway("disabled", "https://disabled.test", "key").setEnabled(false);
        gateway("other", "https://other.test", "key").setModelName("other");
        gateway("insecure", "http://insecure.test", "key");
        gateway("partial", "https://new.test", "").setLegacyConnection(new RenderProperties.Connection("https://old.test", "old"));
        for (String id : List.of("removed", "disabled", "other", "insecure", "partial")) {
            assertThrows(BusinessException.class, () -> vision.locateProducts(id, "定位", images, Scope.VISION_FULL, 1));
        }
        assertThrows(BusinessException.class, () -> vision.locateProducts(BANANA, "定位", List.of(images.getFirst()), Scope.VISION_FULL, 1));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {"not json", "[]", "{}", "{\"items\":{}}", "{\"items\":[]} extra"})
    void rejectsInvalidObservationPayloads(String text) {
        gateway(null, "https://relay.test", "key");
        server.expect(requestTo("https://relay.test/v1/chat/completions"))
            .andRespond(withSuccess(completion(text), MediaType.APPLICATION_JSON));
        assertEquals("INVALID_RESPONSE", failure().getMessage());
        server.verify();
    }

    private LocationFailure failure() {
        return assertThrows(LocationFailure.class, () -> vision.locateProducts(BANANA, "private prompt", images, Scope.VISION_FULL, 25));
    }

    @Test void budgetsGrowAndStopAtPerScopeCaps() {
        assertEquals(16384, Scope.VISION_FULL.maxTokens(25));
        assertEquals(18192, Scope.VISION_FULL.maxTokens(50));
        assertEquals(32768, Scope.VISION_FULL.maxTokens(200));
        assertEquals(8192, Scope.VISION_REGION.maxTokens(5));
        assertEquals(9096, Scope.VISION_REGION.maxTokens(25));
        assertEquals(16384, Scope.VISION_REGION.maxTokens(200));
    }

    @Test void lengthTakesPriorityOverValidJsonAndNeverStoresReasoning() {
        gateway(null, "https://relay.test", "private-key");
        server.expect(requestTo("https://relay.test/v1/chat/completions")).andRespond(withSuccess("""
            {"model":"gemini-4-hydrogen-xhigh","id":"request-25","usage":{"prompt_tokens":4189,"completion_tokens":4096,
             "completion_tokens_details":{"reasoning_tokens":3800}},"choices":[{"finish_reason":"length",
             "message":{"content":"{\\"items\\":[]}","reasoning_content":"private reasoning"}}]}
            """, MediaType.APPLICATION_JSON));
        var report = failure().report();
        assertEquals("TOKEN_LIMIT", report.path("reason").asText());
        assertEquals("length", report.path("finishReason").asText());
        assertEquals("gemini-4-hydrogen-xhigh", report.path("model").asText());
        assertEquals("request-25", report.path("providerRequestId").asText());
        assertEquals(4189, report.path("promptTokens").asInt());
        assertEquals(4096, report.path("completionTokens").asInt());
        assertEquals(3800, report.path("reasoningTokens").asInt());
        assertEquals(200, report.path("httpStatus").asInt());
        assertTrue(report.has("elapsedMs"));
        assertFalse(report.toString().contains("private"));
        assertFalse(report.toString().contains("base64"));
        server.verify();
    }

    @Test void acceptsOnlyTextBlocksAndIgnoresReasoningAndExtraFields() {
        gateway(null, "https://relay.test", "key");
        server.expect(requestTo("https://relay.test/v1/chat/completions")).andRespond(withSuccess("""
            {"choices":[{"finish_reason":"stop","message":{"content":[{"type":"reasoning","text":"private"},
              {"type":"text","text":"{\\"items\\":"},{"type":"text","text":"[],\\"diagnostics\\":\\"private\\"}"}]}}]}
            """, MediaType.APPLICATION_JSON));
        var result = vision.locateProducts(BANANA, "定位", images, Scope.VISION_FULL, 25);
        assertTrue(result.path("items").isArray());
        assertFalse(result.toString().contains("private"));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"reasoning_content\":\"private\"}}]}",
        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":[]}}]}"})
    void rejectsEmptyResponses(String body) {
        gateway(null, "https://relay.test", "key");
        server.expect(requestTo("https://relay.test/v1/chat/completions")).andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
        assertEquals("EMPTY_RESPONSE", failure().getMessage());
        server.verify();
    }

    @ParameterizedTest
    @CsvSource({"400,REQUEST_REJECTED", "401,AUTH_FAILED", "403,AUTH_FAILED", "422,REQUEST_REJECTED", "429,RATE_LIMITED",
        "500,UNAVAILABLE", "504,TIMEOUT"})
    void classifiesHttpErrorsWithoutRetryOrErrorBody(int status, String reason) {
        gateway(null, "https://relay.test", "key");
        server.expect(requestTo("https://relay.test/v1/chat/completions")).andRespond(withStatus(HttpStatus.valueOf(status))
            .header("request-id", "error-id").body("unsupported reasoning_effort: private data"));
        var report = failure().report();
        assertEquals(reason, report.path("reason").asText());
        assertEquals(status, report.path("httpStatus").asInt());
        assertEquals("error-id", report.path("providerRequestId").asText());
        assertFalse(report.toString().contains("private"));
        server.verify();
    }

    @Test void classifiesReadTimeout() {
        gateway(null, "https://relay.test", "key");
        server.expect(requestTo("https://relay.test/v1/chat/completions")).andRespond(withException(new SocketTimeoutException()));
        assertEquals("TIMEOUT", failure().getMessage());
        server.verify();
    }
}
