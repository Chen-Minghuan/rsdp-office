package com.rsdp.officeproduct.importer.service.vision;

import com.fasterxml.jackson.databind.ObjectMapper;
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

class OpenAiVisionModelTest {
    private final RestTemplate http = new RestTemplate();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(http).build();
    private final ObjectMapper json = new ObjectMapper();
    private final VisionModel vision = new OpenAiVisionModel.Factory(http, json).create(new VisionModel.Settings(
        "studio", "custom-vl", null, "openAI", "https://relay.test/api/v1/", " studio-key ", true));
    private final List<byte[]> images = List.of(new byte[120], new byte[150]);
    private static final String URL = "https://relay.test/api/v1/chat/completions";

    private String completion(String text) {
        var response = json.createObjectNode();
        response.putArray("choices").addObject().put("finish_reason", "stop").putObject("message").put("content", text);
        return response.toString();
    }

    @Test void usesSelectedOpenAiConnectionAndSendsOnlyVisionInputs() throws Exception {
        var response = json.readTree(completion("```json\n{\"items\":[{\"furnitureReferenceId\":\"F1\"}]}\n```"));
        response.withObject("").put("id", "request-1").put("model", "gemini-4-hydrogen-revision");
        server.expect(requestTo(URL))
            .andExpect(method(HttpMethod.POST)).andExpect(header("Authorization", "Bearer studio-key"))
            .andExpect(headerDoesNotExist("TT-API-KEY"))
            .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
            .andExpect(content().json("""
                {"model":"custom-vl","stream":false,"temperature":0,"max_tokens":16384,"reasoning_effort":"medium",
                 "response_format":{"type":"json_object"},"messages":[{"role":"user","content":[
                    {"type":"text","text":"定位 F1"},
                    {"type":"image_url","image_url":{"url":"data:image/png;base64,%s"}},
                    {"type":"image_url","image_url":{"url":"data:image/png;base64,%s"}}]}]}
                """.formatted(Base64.getEncoder().encodeToString(images.getFirst()),
                Base64.getEncoder().encodeToString(images.getLast())), true))
            .andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        var result = vision.recognize(new VisionRequest("定位 F1", images, 16384, 0, "medium"));
        assertEquals("F1", result.content().at("/items/0/furnitureReferenceId").asText());
        assertEquals("gemini-4-hydrogen-revision", result.model());
        assertEquals("request-1", result.providerRequestId());
        assertEquals("studio", result.diagnostics().path("modelId").asText());
        assertEquals("custom-vl", result.diagnostics().path("requestedModel").asText());
        assertEquals("openAI", result.diagnostics().path("protocol").asText());
        server.verify();
    }

    @Test void acceptsSingleImageAndGenericJsonWithoutItems() {
        server.expect(requestTo(URL))
            .andExpect(jsonPath("$.reasoning_effort").doesNotExist())
            .andExpect(jsonPath("$.max_tokens").value(8192))
            .andExpect(jsonPath("$.temperature").value(0.25))
            .andExpect(jsonPath("$.messages[0].content.length()").value(2))
            .andRespond(withSuccess(completion("{\"color\":\"red\"}"), MediaType.APPLICATION_JSON)
                .header("x-oneapi-request-id", "gateway-id"));
        var result = vision.recognize(new VisionRequest("颜色", List.of(images.getFirst()), 8192, 0.25, "off"));
        assertEquals("red", result.content().path("color").asText());
        assertEquals("custom-vl", result.model());
        assertEquals("gateway-id", result.providerRequestId());
        server.verify();
    }

    @Test void rejectsInvalidInputsWithoutSending() {
        assertThrows(VisionFailure.class, () -> vision.recognize(new VisionRequest("test", images, 100, 0, "invalid")));
        assertThrows(VisionFailure.class, () -> vision.recognize(new VisionRequest("test", List.of(), 100, 0, "off")));
        assertThrows(VisionFailure.class, () -> vision.recognize(new VisionRequest("test", List.of(new byte[0]), 100, 0, "off")));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {"not json", "[]", "null", "{} {}", "{\"items\":[]} extra"})
    void rejectsInvalidJsonObjects(String text) {
        server.expect(requestTo(URL))
            .andRespond(withSuccess(completion(text), MediaType.APPLICATION_JSON));
        assertEquals("INVALID_RESPONSE", failure().getMessage());
        server.verify();
    }

    private VisionFailure failure() {
        return assertThrows(VisionFailure.class, () -> vision.recognize(new VisionRequest("private prompt", images, 16384, 0, "medium")));
    }

    @Test void lengthTakesPriorityOverValidJsonAndNeverStoresReasoning() {
        server.expect(requestTo(URL)).andRespond(withSuccess("""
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
        assertFalse(report.toString().contains("studio-key"));
        assertFalse(report.toString().contains("base64"));
        server.verify();
    }

    @Test void acceptsOnlyTextBlocksAndIgnoresReasoningAndExtraFields() {
        server.expect(requestTo(URL)).andRespond(withSuccess("""
            {"choices":[{"finish_reason":"stop","message":{"content":[{"type":"reasoning","text":"private"},
              {"type":"text","text":"{\\"items\\":"},{"type":"text","text":"[],\\"diagnostics\\":\\"private\\"}"}]}}]}
            """, MediaType.APPLICATION_JSON));
        var result = vision.recognize(new VisionRequest("定位", images, 16384, 0, "medium"));
        assertTrue(result.content().path("items").isArray());
        assertFalse(result.diagnostics().has("diagnostics"));
        assertFalse(result.toString().contains("private"));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   ", "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"reasoning_content\":\"private\"}}]}",
        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":[]}}]}"})
    void rejectsEmptyResponses(String body) {
        server.expect(requestTo(URL)).andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
        assertEquals("EMPTY_RESPONSE", failure().getMessage());
        server.verify();
    }

    @ParameterizedTest
    @CsvSource({"400,REQUEST_REJECTED", "401,AUTH_FAILED", "403,AUTH_FAILED", "422,REQUEST_REJECTED", "429,RATE_LIMITED",
        "500,UNAVAILABLE", "504,TIMEOUT"})
    void classifiesHttpErrorsWithoutRetryOrErrorBody(int status, String reason) {
        server.expect(requestTo(URL)).andRespond(withStatus(HttpStatus.valueOf(status))
            .header("request-id", "error-id").body("unsupported reasoning_effort: private data"));
        var report = failure().report();
        assertEquals(reason, report.path("reason").asText());
        assertEquals(status, report.path("httpStatus").asInt());
        assertEquals("error-id", report.path("providerRequestId").asText());
        assertFalse(report.toString().contains("private"));
        server.verify();
    }

    @Test void classifiesReadTimeout() {
        server.expect(requestTo(URL)).andRespond(withException(new SocketTimeoutException()));
        assertEquals("TIMEOUT", failure().getMessage());
        server.verify();
    }

    @Test void unavailableSettingsFailWithoutSendingHttp() {
        var settingsList = List.of(
            new VisionModel.Settings("s", "custom-vl", null, "openAI", "https://relay.test", "key", false),
            new VisionModel.Settings("s", "custom-vl", null, "openAI", "https://relay.test", "  ", true),
            new VisionModel.Settings("s", "custom-vl", null, "openAI", "http://relay.test", "key", true),
            new VisionModel.Settings("s", "custom-vl", null, "openAI", "", "key", true));
        for (var settings : settingsList) {
            var model = new OpenAiVisionModel.Factory(http, json).create(settings);
            var report = assertThrows(VisionFailure.class,
                () -> model.recognize(new VisionRequest("p", images, 100, 0, "medium"))).report();
            assertEquals("UNAVAILABLE", report.path("reason").asText());
            assertEquals("s", report.path("modelId").asText());
            assertEquals("openAI", report.path("protocol").asText());
            assertEquals("custom-vl", report.path("requestedModel").asText());
            assertEquals("medium", report.path("reasoningEffort").asText());
            assertTrue(report.has("elapsedMs"));
            assertFalse(report.toString().contains("relay.test"));
        }
        server.verify();
    }

    @Test void normalizesReasoningEffortAndSettingsDefaults() {
        assertEquals("medium", VisionRequest.normalizeReasoningEffort(" Medium "));
        for (String address : List.of("https://relay.test/v1?foo", "https://user@relay.test", "https://relay.test/#fragment", "not a url")) {
            assertFalse(new VisionModel.Settings("s","custom-vl",null,"openAI",address,"k",true).available());
            assertFalse(new com.rsdp.officeproduct.importer.config.RenderProperties.Connection(address,"k").validHttps());
        }
        assertEquals("off", new VisionRequest("p", images, 100, 0, null).reasoningEffort());
        assertEquals("off", new VisionRequest("p", images, 100, 0, "   ").reasoningEffort());
        assertEquals("high", new VisionRequest("p", images, 100, 0, " High ").reasoningEffort());
        var defaults = new VisionModel.Settings(null, " custom-vl ", null, "openAI", "https://relay.test/", "k", true);
        assertEquals("custom-vl", defaults.id());
        assertEquals("custom-vl", defaults.label());
        server.expect(requestTo(URL))
            .andExpect(jsonPath("$.reasoning_effort").value("high"))
            .andRespond(withSuccess(completion("{\"ok\":true}"), MediaType.APPLICATION_JSON));
        var result = vision.recognize(new VisionRequest("p", images, 1024, 0, " HIGH "));
        assertEquals("high", result.diagnostics().path("reasoningEffort").asText());
        server.verify();
    }

    @Test void rejectsUnsupportedFinishReasonsNonTextContentAndOversizedImages() {
        var bodies = List.of(
            "{\"choices\":[{\"finish_reason\":\"content_filter\",\"message\":{\"content\":\"{\\\"items\\\":[]}\"}}]}",
            "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":42}}]}",
            "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":123}]}}]}",
            "[]");
        for (String body : bodies) {
            server.expect(requestTo(URL)).andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
        }
        server.expect(requestTo(URL)).andRespond(withSuccess("null", MediaType.APPLICATION_JSON));
        for (int i = 0; i < bodies.size(); i++) {
            var report = failure().report();
            assertEquals("INVALID_RESPONSE", report.path("reason").asText());
            assertTrue(report.has("reasoningEffort"));
        }
        assertEquals("EMPTY_RESPONSE", failure().getMessage());
        server.verify();

        assertEquals("REQUEST_REJECTED", assertThrows(VisionFailure.class, () ->
            vision.recognize(new VisionRequest("p", List.of(new byte[99]), 100, 0, "low"))).getMessage());
        assertEquals("REQUEST_REJECTED", assertThrows(VisionFailure.class, () ->
            vision.recognize(new VisionRequest("p", List.of(new byte[20_000_001]), 100, 0, "low"))).getMessage());
        server.verify();
    }

    @Test void sendsSystemPromptAndCustomImageMimeType() {
        server.expect(requestTo(URL))
            .andExpect(jsonPath("$.messages[0].role").value("system"))
            .andExpect(jsonPath("$.messages[0].content").value("fixed rules"))
            .andExpect(jsonPath("$.messages[1].role").value("user"))
            .andExpect(jsonPath("$.messages[1].content[0].text").value("dynamic user prompt"))
            .andExpect(jsonPath("$.messages[1].content[1].image_url.url").value(org.hamcrest.Matchers.startsWith("data:image/jpeg;base64,")))
            .andRespond(withSuccess(completion("{\"items\":[]}"), MediaType.APPLICATION_JSON));
        var result = vision.recognize(new VisionRequest("fixed rules", "dynamic user prompt",
            List.of(new byte[120]), List.of("image/jpeg"), 1000, 0, "off"));
        assertTrue(result.content().has("items"));
        server.verify();
    }

    @Test void claudeModelSkipsResponseFormatAndAcceptsEndTurn() {
        var claude = new OpenAiVisionModel.Factory(http, json).create(new VisionModel.Settings(
            "claude-id", "claude-sonnet-4", null, "openAI", "https://relay.test/api/v1/", "studio-key", true));
        var response = json.createObjectNode();
        response.putArray("choices").addObject().put("finish_reason", "end_turn").putObject("message").put("content", "{\"items\":[]}");
        server.expect(requestTo(URL))
            .andExpect(jsonPath("$.response_format").doesNotExist())
            .andRespond(withSuccess(response.toString(), MediaType.APPLICATION_JSON));
        var result = claude.recognize(new VisionRequest("prompt", List.of(new byte[120]), 1000, 0, "off"));
        assertTrue(result.content().has("items"));
        server.verify();
    }
}
