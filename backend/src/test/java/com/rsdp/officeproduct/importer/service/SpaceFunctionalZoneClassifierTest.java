package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.config.OpenAiGatewayProperties;
import com.rsdp.officeproduct.importer.config.VisionProperties;
import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class SpaceFunctionalZoneClassifierTest {
    private final ObjectMapper json = new ObjectMapper();
    private VisionProperties properties;
    private OpenAiGatewayProperties shared;
    private RestTemplate restTemplate;
    private MockRestServiceServer server;
    private SpaceFunctionalZoneClassifier classifier;

    @BeforeEach
    void setup() {
        properties = new VisionProperties();
        properties.setApiKey("test-key");
        properties.setBaseUrl("https://ai.example.test/v1");
        properties.setModel("qwen3-vl-max");
        restTemplate = new RestTemplate();
        server = MockRestServiceServer.bindTo(restTemplate).build();
        shared = new OpenAiGatewayProperties();
        classifier = new SpaceFunctionalZoneClassifier(restTemplate, properties, json,
            new FloorPlanVisionClient(restTemplate, properties, json, shared));
    }

    @ParameterizedTest
    @CsvSource({
        ",              office-zone-vision",
        "qwen4-max,     office-zone",
        "gemini-4-neon, office-zone-neon",
        "gpt-6.2-sol,   office-zone-sol",
        "gpt-6.2-astra, office-zone-astra"
    })
    void magpieClassifiesWithTheDrawingModelOrConfiguredVisionForCad(String modelId, String group) throws Exception {
        properties.setBaseUrl(OfficeMagpie.BASE);
        properties.setModel("qwen3-vl-plus");
        shared.setBaseUrl(OfficeMagpie.BASE);
        shared.setApiKey("test-key");
        String content = json.writeValueAsString(Map.of("zones", List.of(Map.of("index", 0, "functionalZone", "会议区"))));
        String response = json.writeValueAsString(Map.of("choices", List.of(Map.of(
            "finish_reason", "stop", "message", Map.of("content", content)))));
        boolean sol = "gpt-6.2-sol".equals(modelId);
        boolean qwen = modelId == null || "qwen4-max".equals(modelId);
        server.expect(requestTo(OfficeMagpie.BASE + "/chat/completions"))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("group/" + group))
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath(sol ? "$.max_completion_tokens" : "$.max_tokens").value(1024))
            .andExpect(qwen ? jsonPath("$.enable_thinking").value(false) : jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(response, MediaType.APPLICATION_JSON));

        var rooms = List.of(new SpaceFunctionalZoneClassifier.RoomBrief("会议室", "MEETING_ROOM"));
        assertEquals(List.of(SpaceFunctionalZones.MEETING),
            modelId == null ? classifier.classify(rooms) : classifier.classify(rooms, modelId));
        server.verify();
    }

    @Test
    void classifiesRoomsAndFallsBackToOtherForInvalidOrMissing() throws Exception {
        String content = json.writeValueAsString(Map.of("zones", List.of(
            Map.of("index", 0, "functionalZone", "办公区"),
            Map.of("index", 1, "functionalZone", "接待区"),
            Map.of("index", 2, "functionalZone", "乱写分类"))));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(method(org.springframework.http.HttpMethod.POST))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer test-key"))
            .andExpect(jsonPath("$.model").value("qwen3-vl-max"))
            .andExpect(jsonPath("$.temperature").value(0))
            .andExpect(jsonPath("$.response_format.type").value("json_object"))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("## role")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("## task")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("## context")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("## output")))
            .andExpect(jsonPath("$.messages[0].content").value(org.hamcrest.Matchers.containsString("## constraints")))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString("茶水间")))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString("PANTRY")))
            .andRespond(withSuccess(json.writeValueAsString(Map.of("choices", List.of(Map.of(
                "finish_reason", "stop", "message", Map.of("content", content))))), MediaType.APPLICATION_JSON));

        List<String> result = classifier.classify(List.of(
            new SpaceFunctionalZoneClassifier.RoomBrief("总经办", "EXECUTIVE_OFFICE"),
            new SpaceFunctionalZoneClassifier.RoomBrief("茶水间", "PANTRY"),
            new SpaceFunctionalZoneClassifier.RoomBrief("未知空间", "OTHER"),
            new SpaceFunctionalZoneClassifier.RoomBrief("未返回空间", "OTHER")));

        assertEquals(List.of(SpaceFunctionalZones.OFFICE, SpaceFunctionalZones.RECEPTION,
            SpaceFunctionalZones.OTHER, SpaceFunctionalZones.OTHER), result);
        assertEquals("1.0.0", SpaceFunctionalZoneClassifier.promptVersion());
        server.verify();
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"gemini-4-hydrogen", "gpt-6.2-astra"})
    void nonQwenRequestsOmitQwenThinkingParameter(String model) throws Exception {
        properties.setModel(model);
        String content = json.writeValueAsString(Map.of("zones", List.of(Map.of("index", 0, "functionalZone", "会议区"))));
        server.expect(requestTo("https://ai.example.test/v1/chat/completions"))
            .andExpect(jsonPath("$.enable_thinking").doesNotExist())
            .andRespond(withSuccess(json.writeValueAsString(Map.of("choices", List.of(Map.of(
                "finish_reason", "stop", "message", Map.of("content", content))))), MediaType.APPLICATION_JSON));

        assertEquals(List.of(SpaceFunctionalZones.MEETING), classifier.classify(List.of(
            new SpaceFunctionalZoneClassifier.RoomBrief("会议室", "MEETING_ROOM"))));
        server.verify();
    }

    @ParameterizedTest
    @CsvSource({
        "gemini-4-neon, https://drawing-gateway.example.test/v1/chat/completions, gateway-test-key",
        "qwen4-max, https://ai.example.test/v1/chat/completions, test-key"
    })
    void imageClassificationUsesTheSelectedGatewayModel(String modelId, String endpoint, String key) throws Exception {
        properties.setOpenAiApiKey("gateway-test-key");
        properties.setOpenAiBaseUrl("https://drawing-gateway.example.test");
        var zones = List.of(Map.of("index", 0, "functionalZone", "会议区"));
        String encoded = json.writeValueAsString(modelId.equals("qwen4-max") ? zones : Map.of("zones", zones));
        server.expect(requestTo(endpoint))
            .andExpect(header(HttpHeaders.AUTHORIZATION, "Bearer " + key))
            .andExpect(jsonPath("$.model").value(modelId))
            .andExpect(jsonPath("$.messages[1].content").value(org.hamcrest.Matchers.containsString("会议室")))
            .andRespond(withSuccess(json.writeValueAsString(Map.of("choices", List.of(Map.of(
                "finish_reason", "stop", "message", Map.of("content", encoded))))), MediaType.APPLICATION_JSON));

        assertEquals(List.of(SpaceFunctionalZones.MEETING), classifier.classify(
            List.of(new SpaceFunctionalZoneClassifier.RoomBrief("会议室", "MEETING_ROOM")), modelId));
        server.verify();
    }

    @Test
    void unavailableModelFallsBackToOtherWithoutFailingRecognition() {
        properties.setApiKey("");
        List<SpaceFunctionalZoneClassifier.RoomBrief> rooms = List.of(
            new SpaceFunctionalZoneClassifier.RoomBrief("会议室", "MEETING_ROOM"),
            new SpaceFunctionalZoneClassifier.RoomBrief("过道", "CORRIDOR"));
        assertEquals(List.of(SpaceFunctionalZones.OTHER, SpaceFunctionalZones.OTHER), classifier.classify(rooms));
        server.verify();
    }

    @Test
    void normalizeRejectsUnknownAndBuiltinNamedCustom() {
        assertNull(SpaceFunctionalZones.normalize("不存在"));
        assertNull(SpaceFunctionalZones.normalize("CUSTOM:办公区"));
        assertEquals(SpaceFunctionalZones.MEETING, SpaceFunctionalZones.normalize("会议区"));
        assertEquals(SpaceFunctionalZones.CUSTOM_PREFIX + "展陈区", SpaceFunctionalZones.normalize("CUSTOM: 展陈区 "));
        assertEquals(true, SpaceFunctionalZones.isBuiltinName("其他区"));
    }
}
